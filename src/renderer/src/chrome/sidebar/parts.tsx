import { useCallback, useEffect, useRef, useState } from 'react'
import { IconGlobe } from '../../icons'
import { DEFAULT_FOLDER_NAME } from '../../../../shared/model'
import type { BrowserSnapshot, TabView } from '../../../../shared/model'
import type { SidebarActions } from './actions'
import { useSidebar, type MenuItem } from './context'
import { useHold } from './menu'
import { folderOfTab, type SpaceView } from './model'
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
      e.preventDefault()
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        // capture is best-effort; the window listeners below carry the drag
      }
      const root = el.closest('.sb-root') as HTMLElement | null
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return
        // The handle sits on the tab column's inner edge; the rail is not part of `sidebar.width`.
        const kept = root?.dataset.rail === 'hidden' // column-only view: coordinates start at the column
        const rail = kept ? 0 : Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-width')) || 0
        const width = (side === 'left' ? ev.clientX : window.innerWidth - ev.clientX) - rail
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => void actionsRef.current.setSidebarWidth(width))
      }
      // Listen on the window, not the handle: the dock re-lays out as it widens, which can drop element capture.
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return
        window.removeEventListener('pointermove', move, true)
        window.removeEventListener('pointerup', up, true)
        window.removeEventListener('pointercancel', up, true)
        document.documentElement.classList.remove('is-resizing')
      }
      document.documentElement.classList.add('is-resizing')
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', up, true)
      window.addEventListener('pointercancel', up, true)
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
  placeholder,
}: {
  initial: string
  label: string
  onCommit: (value: string) => void
  onCancel: () => void
  placeholder?: string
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
      placeholder={placeholder}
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
      label: s.kind === 'inbox' ? 'Inbox' : s.name,
      onSelect: () => actions.moveToSpace(tab.id, s.id),
    })),
  }
}

/** "Move to folder ▸": every folder of the tab's Space, plus "No folder" when it is in one. */
export function moveToFolderItem(
  folders: { id: string; name: string }[],
  tab: TabView,
  actions: SidebarActions,
  view: SpaceView,
): MenuItem {
  const current = folderOfTab(view, tab.id)?.id ?? null
  const targets = [
    ...(current ? [{ label: 'No folder', onSelect: () => actions.moveTab(tab.id, { parentId: null, folderId: null, index: view.items.length }) }] : []),
    ...folders
      .filter((f) => f.id !== current)
      .map((f) => ({
        label: f.name || DEFAULT_FOLDER_NAME,
        onSelect: () => actions.moveTab(tab.id, { parentId: null, folderId: f.id, index: 0 }),
      })),
  ]
  return { label: 'Move to folder', disabled: targets.length === 0 || !!tab.parentId, onSelect: () => {}, submenu: targets }
}
