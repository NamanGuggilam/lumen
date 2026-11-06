import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconBack, IconClose, IconForward, IconGlobe, IconMax, IconMin, IconReload, IconStop } from '../../icons'
import { useSidebar, type MenuItem } from './context'

export function Favicon({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])
  return (
    <span className="sb-favicon">
      {url && !failed ? <img src={url} alt="" draggable={false} onError={() => setFailed(true)} /> : <IconGlobe />}
    </span>
  )
}

export function TopBar() {
  const { snapshot, actions } = useSidebar()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  return (
    <header className="sb-top">
      {snapshot.platform === 'darwin' ? (
        <div className="sb-traffic" />
      ) : (
        <div className="sb-win no-drag">
          <button className="icon-btn" title="Minimize" onClick={() => actions.windowControl('minimize')}>
            <IconMin />
          </button>
          <button className="icon-btn" title="Maximize" onClick={() => actions.windowControl('maximize')}>
            <IconMax />
          </button>
          <button className="icon-btn sb-win-close" title="Close" onClick={() => actions.windowControl('close')}>
            <IconClose />
          </button>
        </div>
      )}
      <div className="sb-nav no-drag">
        <button className="icon-btn" title="Back" disabled={!tab?.canGoBack} onClick={() => actions.back()}>
          <IconBack />
        </button>
        <button className="icon-btn" title="Forward" disabled={!tab?.canGoForward} onClick={() => actions.forward()}>
          <IconForward />
        </button>
        {tab?.loading ? (
          <button className="icon-btn" title="Stop" onClick={() => actions.stop()}>
            <IconStop />
          </button>
        ) : (
          <button className="icon-btn" title="Reload" disabled={!tab} onClick={() => actions.reload()}>
            <IconReload />
          </button>
        )}
      </div>
    </header>
  )
}

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) })
  }, [x, y])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  useEffect(() => ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus(), [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const btns = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
    const i = btns.indexOf(document.activeElement as HTMLElement)
    btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus()
  }
  return (
    <div ref={ref} className="sb-menu no-drag" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={onKeyDown}>
      {items.map((it) => (
        <button
          key={it.label}
          role="menuitem"
          disabled={it.disabled}
          className={it.danger ? 'danger' : undefined}
          onClick={() => {
            onClose()
            it.onSelect()
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function ResizeHandle() {
  const { snapshot, actions } = useSidebar()
  const side = snapshot.settings.sidebar.side
  const frame = useRef(0)
  const actionsRef = useRef(actions)
  actionsRef.current = actions
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = e.currentTarget
      el.setPointerCapture(e.pointerId)
      const move = (ev: PointerEvent) => {
        const width = side === 'left' ? ev.clientX : window.innerWidth - ev.clientX
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => void actionsRef.current.setSidebarWidth(width))
      }
      const up = () => {
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', up)
        el.removeEventListener('pointercancel', up)
      }
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', up)
      el.addEventListener('pointercancel', up)
    },
    [side],
  )
  return <div className="sb-resize no-drag" data-side={side} onPointerDown={onPointerDown} />
}
