import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BrowserSnapshot } from '../../../../shared/model'
import type { ExtensionInfo } from '../../../../shared/extensions'
import type { SidebarActions } from './actions'
import { SidebarCtx, type MenuItem, type SidebarCtxValue } from './context'
import { useTabDrag } from './drag'
import { BottomStrip } from './BottomStrip'
import { LockedGrid } from './LockedGrid'
import { ContextMenu } from './menu'
import { SnoozePicker } from './SnoozePicker'
import { buildSpaceView, neighborSpaceId, normalSpaces, spaceDirection } from './model'
import { Favicon, ResizeHandle, TopBar } from './parts'
import { PageTree } from './PageTree'
import { PinnedExtensions } from '../../extensions/PinnedExtensions'
import { headerExtensions } from '../../extensions/store'
import { SpaceRow } from './SpaceRow'
import { createSwipeDetector } from './swipe'
import './sidebar.css'

export type { SidebarActions } from './actions'

export interface SidebarProps {
  snapshot: BrowserSnapshot
  actions: SidebarActions
  /** Extensions of the active profile; pinned ones show under the header. */
  extensions?: ExtensionInfo[]
  /** Window focus. Defaults to tracking the chrome renderer's own focus/blur. */
  focused?: boolean
}

function useWindowFocus(override?: boolean): boolean {
  const [focused, setFocused] = useState(() => (typeof document === 'undefined' ? true : document.hasFocus()))
  useEffect(() => {
    const on = () => setFocused(true)
    const off = () => setFocused(false)
    const vis = () => setFocused(document.visibilityState === 'visible' && document.hasFocus())
    window.addEventListener('focus', on)
    window.addEventListener('blur', off)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.removeEventListener('focus', on)
      window.removeEventListener('blur', off)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [])
  return override ?? focused
}

const NO_EXTENSIONS: ExtensionInfo[] = []

export function Sidebar({ snapshot, actions, extensions = NO_EXTENSIONS, focused }: SidebarProps) {
  const { settings, sidebar, spaces, activeSpaceId } = snapshot
  const rootRef = useRef<HTMLElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const isFocused = useWindowFocus(focused)
  const { state: drag, begin: beginDrag } = useTabDrag(rootRef, ghostRef, snapshot, actions)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const [picker, setPicker] = useState<{ tabId: string; x: number; y: number } | null>(null)
  const closePicker = useCallback(() => setPicker(null), [])
  const openSnoozePicker = useCallback((tabId: string, x: number, y: number) => setPicker({ tabId, x, y }), [])
  const openMenu = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, items })
  }, [])

  // Slide direction, derived during render from the previous active Space.
  const [track, setTrack] = useState<{ id: string; dir: 'none' | 'next' | 'prev' }>({ id: activeSpaceId, dir: 'none' })
  if (track.id !== activeSpaceId) {
    setTrack({ id: activeSpaceId, dir: spaceDirection(spaces, track.id, activeSpaceId) })
  }

  // Two-finger swipe between Spaces.
  const latest = useRef({ spaces, activeSpaceId, actions })
  latest.current = { spaces, activeSpaceId, actions }
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const det = createSwipeDetector()
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || e.deltaMode !== 0) return
      const r = det.push(e.deltaX, e.deltaY, e.timeStamp)
      if (r.consumed) e.preventDefault()
      if (r.direction) {
        const { spaces: sp, activeSpaceId: cur, actions: act } = latest.current
        const next = neighborSpaceId(normalSpaces(sp), cur, r.direction)
        if (next) void act.activateSpace(next)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [sidebar.collapsed])

  // A drag in progress keeps a floating sidebar open.
  const dragging = !!drag
  useEffect(() => {
    if (!dragging) return
    latest.current.actions.holdOpen('drag', true)
    return () => latest.current.actions.holdOpen('drag', false)
  }, [dragging])

  const ctx = useMemo<SidebarCtxValue>(
    () => ({ snapshot, actions, extensions, drag, beginDrag, openMenu, openSnoozePicker }),
    [snapshot, actions, extensions, drag, beginDrag, openMenu, openSnoozePicker],
  )
  const space = spaces.find((s) => s.id === activeSpaceId) ?? spaces[0]
  const view = useMemo(() => buildSpaceView(snapshot, activeSpaceId), [snapshot, activeSpaceId])
  if (sidebar.collapsed || !space) return null

  return (
    <SidebarCtx.Provider value={ctx}>
      <aside
        ref={rootRef}
        className={`sb-root glass-surface${isFocused ? '' : ' unfocused'}`}
        data-side={settings.sidebar.side}
        style={{ width: sidebar.width, '--space-tint': space.color } as CSSProperties}
        aria-label="Sidebar"
        data-edge-hold={drag ? 'drag' : undefined}
      >
        <TopBar />
        <PinnedExtensions items={headerExtensions(extensions)} onActivate={(ext, anchor) => void actions.activateExtension(ext.id, anchor)} />
        <SpaceRow />
        <div
          className="sb-body no-drag"
          onDoubleClick={(e) => {
            // Double-click on empty sidebar space opens a new tab.
            const t = e.target as HTMLElement
            if (!t.closest('[data-dnd-row],[data-dnd-tile],button,input,.sb-menu,.sb-pop')) void actions.newTab()
          }}
        >
          <div className="sb-pane" key={activeSpaceId} data-dir={track.dir}>
            <LockedGrid tabs={view.locked} />
            {(view.locked.length > 0 || drag) && <div className="sb-divider" />}
            <PageTree view={view} />
          </div>
        </div>
        <BottomStrip />
        <ResizeHandle />
        {drag && (
          <div className="sb-ghost" ref={ghostRef}>
            <Favicon url={drag.faviconUrl} />
            <span className="sb-title">{drag.label}</span>
          </div>
        )}
        {picker && (
          <SnoozePicker
            x={picker.x}
            y={picker.y}
            onClose={closePicker}
            onPick={(until) => {
              closePicker()
              void actions.snoozeTab(picker.tabId, until)
            }}
          />
        )}
        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={closeMenu} />}
      </aside>
    </SidebarCtx.Provider>
  )
}
