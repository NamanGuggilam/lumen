import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { OverlayShowPayload, OverlaySnapshot } from '../../../shared/ipc'
import { Sidebar } from '../chrome/sidebar'
import { useEdgeHold } from '../edge/useEdgeHold'
import { DropZones } from './DropZones'
import { AutofillCardView } from './Autofill'
import { FindLayer } from './FindBar'
import type { AutofillCard } from '../../../shared/passwords'
import { PeekFrame } from './peek/PeekFrame'
import { PaletteHost } from './PaletteHost'
import { PermissionPrompt } from './PermissionPrompt'
import type { PermissionPromptPayload } from '../../../shared/permissions'
import { ToastCard } from '../chrome/sidebar/Toasts'
import { IconCheck, IconCopy, IconShield } from '../icons'
import { SiteInfoPopover } from './SiteInfo'
import { PageToolsLayer } from './PageTools'
import { useExtensions } from '../extensions/store'
import { ExtensionsLayer, PermissionLayer, PopupLayer } from '../extensions/ExtensionOverlays'
import type { ExtensionPermissionPrompt } from '../../../shared/extensions'
import type { Rect } from '../../../shared/ipc'
import { useSidebarActions } from '../sidebarActions'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'

const api = window.browserAPI

export function Overlay() {
  useTheme()
  const [open, setOpen] = useState<OverlayShowPayload | null>(null)
  const [snap, setSnap] = useState<OverlaySnapshot | null>(null)
  /** Glass backdrop for the floating sidebar, captured while the edge was primed (seq 0), never mid-reveal. */
  const [primeSnap, setPrimeSnap] = useState<OverlaySnapshot | null>(null)
  const [prompt, setPrompt] = useState<PermissionPromptPayload | null>(null)
  const [extPrompt, setExtPrompt] = useState<ExtensionPermissionPrompt | null>(null)
  const [frame, setFrame] = useState<Rect | null>(null)
  const [card, setCard] = useState<AutofillCard | null>(null)
  const [findState, setFindState] = useState<{ text: string; focus: number } | null>(null)
  const [findResult, setFindResult] = useState<{ active: number; total: number } | null>(null)
  /** Page tools opened from the floating sidebar: drawn here, over the (widened) sidebar overlay. */
  const [inlineTools, setInlineTools] = useState<{ anchor: Rect; strip: Rect } | null>(null)

  useEffect(() => {
    const offs = [
      api.on('overlay:show', (p) => {
        setSnap(null)
        setFrame(null)
        setOpen(p)
        // Two frames: the first commits React's DOM, the second runs after it has painted.
        // The floating sidebar reports only after its slide (no IPC while it animates).
        const delay = p.kind === 'sidebar' ? Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--user-dur-open')) || 0 : 0
        const report = () => requestAnimationFrame(() => requestAnimationFrame(() => api.invoke('overlay:painted', { seq: p.seq })))
        if (delay) setTimeout(report, delay + 20)
        else report()
      }),
      api.on('overlay:snapshot', (s) => (s.seq === 0 ? setPrimeSnap(s) : setSnap(s))),
      api.on('permission:prompt', (p) => setPrompt(p)),
      api.on('extensions:permissionPrompt', (p) => setExtPrompt(p)),
      api.on('extensions:popupFrame', (r) => setFrame(r)),
      api.on('autofill:card', (c) => setCard(c)),
      api.on('find:state', (f) => setFindState(f)),
      api.on('find:result', (r) => setFindResult(r)),
      api.on('pagetools:inline', (t) => setInlineTools(t)),
      api.on('overlay:hide', () => {
        setOpen(null)
        setSnap(null)
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  // The floating sidebar is always mounted (closed, off the edge), so a reveal is just a class flip.
  const sidebarOpen = open?.kind === 'sidebar' ? open : null
  const warm = (
    <SlidingPanel open={sidebarOpen} strip={inlineTools?.strip ?? null}>
      {sidebarOpen?.style === 'glass' && primeSnap && <img className="snapshot strong" src={primeSnap.dataUrl} alt="" draggable={false} />}
      {/* Glass only over a real backdrop; without one the card is solid, so the page never bleeds through the tabs. */}
      <div className={`sidebar-float-glass ${sidebarOpen?.style === 'glass' && primeSnap ? '' : 'solid'}`} />
      <FloatingSidebar />
    </SlidingPanel>
  )
  return (
    <>
      {warm}
      {sidebarOpen && inlineTools && <PageToolsLayer anchor={inlineTools.anchor} onClose={() => void api.invoke('pagetools:close')} />}
      {open?.kind === 'autofill' && card && <AutofillCardView card={card} />}
      {open?.kind === 'find' && <FindLayer state={findState} result={findResult} />}
      {open && open.kind !== 'sidebar' && open.kind !== 'autofill' && open.kind !== 'find' && <OverlayBody open={open} snap={snap} prompt={prompt} extPrompt={extPrompt} frame={frame} />}
    </>
  )
}

function OverlayBody({ open, snap, prompt, extPrompt, frame }: { open: OverlayShowPayload; snap: OverlaySnapshot | null; prompt: PermissionPromptPayload | null; extPrompt: ExtensionPermissionPrompt | null; frame: Rect | null }) {
  const r = open.contentRect
  const close = () => api.invoke('overlay:close')
  const glass = open.style === 'glass'

  if (open.kind === 'toast') return <ToastLayer />
  if (open.kind === 'extensions') return <ExtensionsLayer anchor={frame} onClose={close} />
  if (open.kind === 'pageTools') return <PageToolsLayer anchor={frame} onClose={close} />
  if (open.kind === 'extensionPopup') return <PopupLayer frame={frame} onClose={close} />
  if (open.kind === 'extensionPermission') return <PermissionLayer open={open} prompt={extPrompt} onCancel={close} />

  if (open.kind === 'permission')
    return prompt ? (
      <PermissionPrompt key={prompt.requestId} prompt={prompt} onAnswer={(a) => void api.invoke('permission:respond', { requestId: prompt.requestId, ...a })} />
    ) : null

  if (open.kind === 'dropzones')
    return <DropZones active={open.dropzone ?? null} contentRect={open.contentRect} edgeFraction={open.edgeFraction} />

  if (open.kind === 'peek') return <PeekLayer />

  return (
    <div className="overlay-root" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="page-backdrop" style={{ left: r.x, top: r.y, width: r.width, height: r.height }}>
        {glass && snap?.seq === open.seq && <img className="snapshot" src={snap.dataUrl} alt="" draggable={false} />}
        <div className="scrim" onMouseDown={close} />
      </div>
      {open.kind === 'url' && <UrlBar key={open.seq} payload={open} glass={glass} onClose={close} />}
      {open.kind === 'siteinfo' && <SiteInfoStandalone payload={open} onClose={close} />}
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
  const [siteInfo, setSiteInfo] = useState(false)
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
      {payload.mode === 'navigate' && (
        <div className="urlbar-shield-wrap">
          <button
            type="button"
            className="icon-btn"
            title="Site info"
            aria-label="Site info"
            aria-expanded={siteInfo}
            onClick={() => setSiteInfo((o) => !o)}
          >
            <IconShield />
          </button>
          {siteInfo && (
            <div className="siteinfo-pop">
              <SiteInfoPopover onClose={() => setSiteInfo(false)} />
            </div>
          )}
        </div>
      )}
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

/** Site info opened from the sidebar button: the same popover, anchored to the page area on the sidebar's side. */
function SiteInfoStandalone({ payload, onClose }: { payload: OverlayShowPayload; onClose: () => void }) {
  const side = useUi((s) => s.state?.settings.sidebar.side ?? 'left')
  const r = payload.contentRect
  const pos = side === 'left' ? { left: r.x, top: r.y } : { right: window.innerWidth - (r.x + r.width), top: r.y }
  return (
    <div className="siteinfo-standalone" style={pos} onMouseDown={(e) => e.stopPropagation()}>
      <SiteInfoPopover onClose={onClose} />
    </div>
  )
}

/** The real sidebar, rendered in the overlay layer while the docked one is collapsed. */
const FloatingSidebar = memo(function FloatingSidebar() {
  const state = useUi((s) => s.state)
  const actions = useSidebarActions()
  const extensions = useExtensions((s) => s.list)
  const root = useRef<HTMLDivElement>(null)
  const side = state?.settings.sidebar.side ?? 'left'
  // Auto-hide never hides while you type, rename, use a menu or drag; hover keeps it open.
  useEdgeHold(
    root,
    (reason, on) => void api.invoke('edge:hold', { side, reason, on }),
    (inside) => void api.invoke('edge:pointer', { side, inside }),
  )
  // The root always renders (even before the first state arrives): useEdgeHold attaches to it once, on mount. When
  // this returned null until state came, the hook never attached and menus / typing / drags didn't hold the sidebar.
  const space = state?.spaces.find((x) => x.id === state.activeSpaceId)
  return (
    <div ref={root} className="sidebar-float-inner" style={{ ['--space-tint' as string]: space?.color }}>
      {state && <Sidebar snapshot={{ ...state, sidebar: { ...state.sidebar, collapsed: false } }} actions={actions} extensions={extensions} focused hideRail={!!state.rail?.keptVisible} />}
    </div>
  )
})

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
/**
 * The floating sidebar card. Mounted for the overlay's whole life at the closed pose (already laid
 * out and styled), so opening starts the slide on the very frame the reveal arrives.
 */
function SlidingPanel({ open, strip, children }: { open: OverlayShowPayload | null; strip: Rect | null; children: ReactNode }) {
  const seq = open?.seq ?? -1
  const [shown, setShown] = useState(false)
  const [moving, setMoving] = useState(false)
  const side = useUi((s) => s.state?.settings.sidebar.side ?? 'left')
  const exiting = useRef(false)
  const seqRef = useRef(seq)
  seqRef.current = seq
  const el = useRef<HTMLDivElement>(null)

  // Reveal / hide follow the overlay state directly: no mount, no extra frames.
  useLayoutEffect(() => {
    exiting.current = false
    setMoving(true)
    setShown(open !== null)
  }, [open, seq])

  useEffect(() => {
    const offs = [
      // Start the slide in the IPC handler itself, before React renders anything. React then
      // reconciles to the same classes.
      api.on('overlay:show', (p) => {
        if (p.kind === 'sidebar') el.current?.classList.add('is-open', 'is-moving')
      }),
      api.on('overlay:exit', (p) => {
        if (p.seq !== seqRef.current) return
        exiting.current = true
        setMoving(true)
        setShown(false)
      }),
      api.on('overlay:enter', (p) => {
        if (p.seq !== seqRef.current) return
        exiting.current = false
        setMoving(true)
        setShown(true)
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  return (
    <div
      ref={el}
      className={['sidebar-float', `from-${side}`, shown ? 'is-open' : '', moving ? 'is-moving' : ''].join(' ')}
      inert={!shown}
      aria-hidden={!shown}
      // Overlay widened for the page tools card: keep the card exactly where it was (its usual strip, inset).
      style={strip ? { left: `calc(${strip.x}px + var(--page-inset))`, width: `calc(${strip.width}px - 2 * var(--page-inset))`, right: 'auto' } : undefined}
      onTransitionEnd={(e) => {
        if (e.target !== e.currentTarget) return
        // transform ends the slide; under reduced motion only opacity transitions.
        if (e.propertyName !== 'transform' && e.propertyName !== 'opacity') return
        setMoving(false)
        if (exiting.current && !shown) {
          exiting.current = false
          void api.invoke('overlay:exited', { seq: seqRef.current })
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
