import { useCallback, useEffect, useRef, useState } from 'react'
import { IconBack, IconClose, IconForward, IconGlobe, IconMax, IconMin, IconReload, IconBlocks, IconShield, IconStop } from '../../icons'
import type { BrowserSnapshot, TabView } from '../../../../shared/model'
import type { SidebarActions } from './actions'
import { useSidebar, type MenuItem } from './context'
import { useHold } from './menu'
import { snoozeChoices } from './snooze'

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
        <button className="icon-btn" title="Site info" aria-label="Site info" disabled={!tab} onClick={() => actions.openSiteInfo()}>
          <IconShield />
        </button>
        <button
          className="icon-btn"
          title="Extensions"
          aria-label="Extensions"
          data-testid="ext-header-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            void actions.openExtensionsMenu({ x: r.x, y: r.y, width: r.width, height: r.height })
          }}
        >
          <IconBlocks />
        </button>
      </div>
    </header>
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

/** Inline rename field. Enter/blur commit, Escape cancels. */
export function RenameInput({
  initial,
  label,
  onCommit,
  onCancel,
}: {
  initial: string
  label: string
  onCommit: (value: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  useHold('rename', true)
  const finish = (commit: boolean) => {
    if (done.current) return
    done.current = true
    if (commit) onCommit(draft)
    else onCancel()
  }
  return (
    <input
      className="sb-input"
      data-edge-hold="rename"
      autoFocus
      value={draft}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
    />
  )
}

/** "Snooze ▸" menu entry: presets with their resolved time, plus "Pick a date & time…". Not for locked tabs. */
export function snoozeItem(
  tab: TabView,
  actions: SidebarActions,
  openPicker: (tabId: string, x: number, y: number) => void,
  at: { x: number; y: number },
  now: Date = new Date(),
): MenuItem {
  return {
    label: 'Snooze',
    onSelect: () => {},
    submenu: [
      ...snoozeChoices(now).map((c) => ({
        label: c.label,
        secondary: c.when,
        onSelect: () => actions.snoozeTab(tab.id, c.until),
      })),
      { label: 'Pick a date & time…', onSelect: () => openPicker(tab.id, at.x, at.y) },
    ],
  }
}

/** "Move to Space ▸" menu entry listing every other Space (and the Inbox). */
export function moveToSpaceItem(snapshot: BrowserSnapshot, tab: TabView, actions: SidebarActions): MenuItem {
  const others = snapshot.spaces.filter((s) => s.id !== tab.spaceId)
  return {
    label: 'Move to Space',
    disabled: others.length === 0,
    onSelect: () => {},
    submenu: others.map((s) => ({
      label: s.kind === 'inbox' ? 'Inbox' : (s.icon ? s.icon + ' ' : '') + s.name,
      onSelect: () => actions.moveToSpace(tab.id, s.id),
    })),
  }
}
