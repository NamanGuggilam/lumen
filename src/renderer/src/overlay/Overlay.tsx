import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { OverlayShowPayload, OverlaySnapshot } from '../../../shared/ipc'
import { Sidebar } from '../chrome/sidebar'
import { useEdgeHold } from '../edge/useEdgeHold'
import { DropZones } from './DropZones'
import { PeekFrame } from './peek/PeekFrame'
import { PaletteHost } from './PaletteHost'
import { ToastCard } from '../chrome/sidebar/Toasts'
import { IconCheck, IconCopy } from '../icons'
import { useSidebarActions } from '../sidebarActions'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'

const api = window.browserAPI

export function Overlay() {
  useTheme()
  const [open, setOpen] = useState<OverlayShowPayload | null>(null)
  const [snap, setSnap] = useState<OverlaySnapshot | null>(null)

  useEffect(() => {
    const offs = [
      api.on('overlay:show', (p) => {
        setSnap(null)
        setOpen(p)
        // Two frames: the first commits React's DOM, the second runs after it has painted.
        requestAnimationFrame(() => requestAnimationFrame(() => api.invoke('overlay:painted', { seq: p.seq })))
      }),
      api.on('overlay:snapshot', (s) => setSnap(s)),
      api.on('overlay:hide', () => {
        setOpen(null)
        setSnap(null)
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  if (!open) return null
  const r = open.contentRect
  const close = () => api.invoke('overlay:close')
  const glass = open.style === 'glass'

  if (open.kind === 'toast') return <ToastLayer />

  if (open.kind === 'dropzones')
    return <DropZones active={open.dropzone ?? null} contentRect={open.contentRect} edgeFraction={open.edgeFraction} />

  if (open.kind === 'peek') return <PeekLayer />

  if (open.kind === 'sidebar') {
    return (
      <SlidingPanel key={open.seq} seq={open.seq}>
        {glass && snap?.seq === open.seq && <img className="snapshot strong" src={snap.dataUrl} alt="" draggable={false} />}
        <div className={`sidebar-float-glass ${glass ? '' : 'solid'}`} />
        <FloatingSidebar />
      </SlidingPanel>
    )
  }

  return (
    <div className="overlay-root" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="page-backdrop" style={{ left: r.x, top: r.y, width: r.width, height: r.height }}>
        {glass && snap?.seq === open.seq && <img className="snapshot" src={snap.dataUrl} alt="" draggable={false} />}
        <div className="scrim" onMouseDown={close} />
      </div>
      {open.kind === 'url' && <UrlBar key={open.seq} payload={open} glass={glass} onClose={close} />}
      {open.kind === 'palette' && <PaletteHost key={open.seq} payload={open} glass={glass} onClose={close} />}
    </div>
  )
}

function UrlBar({ payload, glass, onClose }: { payload: OverlayShowPayload; glass: boolean; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(() => {
    try {
      return decodeURI(payload.url)
    } catch {
      return payload.url
    }
  })
  const [copied, setCopied] = useState(false)
  const r = payload.contentRect

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const copy = async () => {
    await api.invoke('clipboard:writeText', { text: payload.url })
    setCopied(true)
    setTimeout(onClose, 450)
  }

  return (
    <form
      className={`urlbar card ${glass ? 'glass' : 'solid'}`}
      style={{ left: r.x + r.width / 2, top: r.y + Math.min(96, r.height * 0.12), width: Math.min(680, r.width - 48) }}
      onSubmit={(e) => {
        e.preventDefault()
        const v = value.trim()
        if (v) void api.invoke('tab:navigate', { input: v, newTab: payload.mode === 'newTab' })
        onClose()
      }}
    >
      <input
        ref={input}
        className="urlbar-input"
        value={value}
        spellCheck={false}
        autoComplete="off"
        aria-label="Address"
        placeholder={payload.mode === 'newTab' ? 'Search or enter address' : undefined}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
      />
      {payload.mode === 'navigate' && (
        <button type="button" className="icon-btn" title="Copy URL" onClick={copy}>
          {copied ? <IconCheck /> : <IconCopy />}
        </button>
      )}
    </form>
  )
}

/** The real sidebar, rendered in the overlay layer while the docked one is collapsed. */
function FloatingSidebar() {
  const state = useUi((s) => s.state)
  const actions = useSidebarActions()
  const root = useRef<HTMLDivElement>(null)
  const side = state?.settings.sidebar.side ?? 'left'
  // Auto-hide never hides while you type, rename, use a menu or drag; hover keeps it open.
  useEdgeHold(
    root,
    (reason, on) => void api.invoke('edge:hold', { side, reason, on }),
    (inside) => void api.invoke('edge:pointer', { side, inside }),
  )
  if (!state) return null
  const space = state.spaces.find((x) => x.id === state.activeSpaceId)
  return (
    <div ref={root} className="sidebar-float-inner" style={{ ['--space-tint' as string]: space?.color }}>
      <Sidebar snapshot={{ ...state, sidebar: { ...state.sidebar, collapsed: false } }} actions={actions} focused />
    </div>
  )
}

/** Bottom-centre toast stack (the overlay view is sized to just this strip). */
function ToastLayer() {
  const toasts = useUi((s) => s.state?.toasts ?? [])
  const actions = useSidebarActions()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} actions={actions} />
      ))}
    </div>
  )
}

/**
 * Floating sidebar container: glides in on mount, slides away on 'overlay:exit' and only then tells
 * main to hide the view (transitionend). 'overlay:enter' mid-exit reverses from the current position —
 * CSS transitions retarget from the computed value, so nothing snaps or restarts.
 * Only transform + opacity animate (compositor-only); will-change is set just while moving.
 */
function SlidingPanel({ seq, children }: { seq: number; children: ReactNode }) {
  const [shown, setShown] = useState(false)
  const [moving, setMoving] = useState(true)
  const side = useUi((s) => s.state?.settings.sidebar.side ?? 'left')
  const exiting = useRef(false)

  useEffect(() => {
    // Mount at the closed position, then flip to open on the next frame so the transition runs.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
    const offs = [
      api.on('overlay:exit', (p) => {
        if (p.seq !== seq) return
        exiting.current = true
        setMoving(true)
        setShown(false)
      }),
      api.on('overlay:enter', (p) => {
        if (p.seq !== seq) return
        exiting.current = false
        setMoving(true)
        setShown(true)
      }),
    ]
    return () => {
      cancelAnimationFrame(raf)
      offs.forEach((off) => off())
    }
  }, [seq])

  return (
    <div
      className={['sidebar-float', `from-${side}`, shown ? 'is-open' : '', moving ? 'is-moving' : ''].join(' ')}
      onTransitionEnd={(e) => {
        if (e.target !== e.currentTarget) return
        // transform ends the slide; under reduced motion only opacity transitions.
        if (e.propertyName !== 'transform' && e.propertyName !== 'opacity') return
        setMoving(false)
        if (exiting.current && !shown) {
          exiting.current = false
          void api.invoke('overlay:exited', { seq })
        }
      }}
    >
      {children}
    </div>
  )
}

/** Peek: scrim + card shadow + control bar; the native page view sits above this, inside `cardRect`. */
function PeekLayer() {
  const peek = useUi((s) => s.state?.peek ?? null)
  if (!peek?.cardRect || !peek.barRect) return null
  return (
    <PeekFrame
      title={peek.title}
      url={peek.url}
      faviconUrl={peek.faviconUrl}
      cardRect={peek.cardRect}
      barRect={peek.barRect}
      closing={peek.phase === 'closing'}
      onExpand={() => api.invoke('peek:expand', { target: 'tab' })}
      onSplit={() => api.invoke('peek:expand', { target: 'split' })}
      onClose={() => api.invoke('peek:close')}
    />
  )
}
