import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BrowserSnapshot, Space } from '../../../../shared/model'
import type { ExtensionInfo } from '../../../../shared/extensions'
import type { SidebarActions } from './actions'
import type { MenuSpec } from '../../../../shared/ipc'
import { SidebarCtx, type Editing, type EditorMode, type MenuItem, type SidebarCtxValue } from './context'
import { useTabDrag } from './drag'
import { SidebarFooter } from './BottomStrip'
import { SnoozePicker } from './SnoozePicker'
import { buildSpaceView, normalSpaces, spaceDirection } from './model'
import { Favicon, ResizeHandle } from './parts'
import { SpaceHeadRow, TabHeader } from './TabHeader'
import { SpaceRail } from './SpaceRail'
import { SpaceEditor } from './SpaceEditor'
import { SpaceSettings } from './SpaceSettings'
import { PageTree } from './PageTree'
import { PeekPane, SpacePane, useSpaceSwipe } from './SwipeTrack'

/** Pointer left the rail icon and the peek: the peek ends after this (time to cross into it). */
const RAIL_PEEK_LEAVE_MS = 250
import './sidebar.css'

export type { SidebarActions } from './actions'

export interface SidebarProps {
  snapshot: BrowserSnapshot
  actions: SidebarActions
  /** Extensions of the active profile; pinned ones show under the header. */
  extensions?: ExtensionInfo[]
  /** Window focus. Defaults to tracking the chrome renderer's own focus/blur. */
  focused?: boolean
  /** Only the Space rail (the kept strip beside the page while the tab column is hidden). */
  railOnly?: boolean
  /** The tab column only: the rail is already on screen beside it (kept rail + floating column). */
  hideRail?: boolean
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

export function Sidebar({ snapshot, actions, extensions = NO_EXTENSIONS, focused, railOnly, hideRail }: SidebarProps) {
  const { settings, sidebar, spaces, activeSpaceId: realActiveSpaceId } = snapshot
  // While a swipe's snap animates, the model has already switched (the page loads meanwhile) but the sidebar keeps
  // showing the Space it is sliding away from as "current"; the swipe hook releases the hold when the snap ends.
  const [held, setHeld] = useState<string | null>(null)
  const activeSpaceId = held && spaces.some((s) => s.id === held) ? held : realActiveSpaceId
  // Watchdog: a hold never outlives a swipe's landing (a lost confirmation must not leave the old Space showing).
  useEffect(() => {
    if (!held) return
    const t = window.setTimeout(() => setHeld(null), 1500)
    return () => window.clearTimeout(t)
  }, [held])
  const rootRef = useRef<HTMLElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const isFocused = useWindowFocus(focused)
  const { state: drag, begin: beginDrag, beginFolder: beginFolderDrag } = useTabDrag(rootRef, ghostRef, snapshot, actions)
  // Context menus are native (main: popupMenu): they draw above the page views, so submenus are never hidden.
  const [menu, setMenu] = useState(false)
  const latestActions = useRef(actions)
  latestActions.current = actions
  const [picker, setPicker] = useState<{ tabId: string; x: number; y: number } | null>(null)
  const closePicker = useCallback(() => setPicker(null), [])
  const openSnoozePicker = useCallback((tabId: string, x: number, y: number) => setPicker({ tabId, x, y }), [])
  const [editor, setEditor] = useState<EditorMode | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const openSpaceEditor = useCallback((m: EditorMode) => setEditor(m), [])
  const openMenu = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault()
    e.stopPropagation()
    const spec = (list: MenuItem[]): MenuSpec[] =>
      list.map((it) => ({ label: it.label, disabled: it.disabled, secondary: it.secondary, submenu: it.submenu ? spec(it.submenu) : undefined }))
    const acts = latestActions.current
    acts.holdOpen('context-menu', true)
    setMenu(true)
    void acts
      .popupMenu(spec(items))
      .then((path) => {
        const top = path ? items[path[0]!] : undefined
        const item = top && path!.length > 1 ? top.submenu?.[path![1]!] : top
        item?.onSelect()
      })
      .catch(() => {})
      .finally(() => {
        acts.holdOpen('context-menu', false)
        setMenu(false)
      })
  }, [])

  // Two-finger swipe between Spaces (see SwipeTrack.tsx). Declared before the slide direction: a swiped-to Space
  // arrives without the slide-in nudge because the track already showed it.
  const trackRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ spaces, activeSpaceId, realActiveSpaceId, setHeld, actions, activeTabId: snapshot.activeTabId, blocked: false })
  latest.current = { spaces, activeSpaceId, realActiveSpaceId, setHeld, actions, activeTabId: snapshot.activeTabId, blocked: !!drag || !!menu || !!picker || !!editor || !!editing }
  const { live: swiping, swipedTo } = useSpaceSwipe(rootRef, trackRef, latest, !railOnly && !sidebar.collapsed)

  // Slide direction, derived during render from the previous active Space.
  const [track, setTrack] = useState<{ id: string; dir: 'none' | 'next' | 'prev' }>({ id: activeSpaceId, dir: 'none' })
  if (track.id !== activeSpaceId) {
    setTrack({ id: activeSpaceId, dir: swipedTo.current === activeSpaceId ? 'none' : spaceDirection(spaces, track.id, activeSpaceId) })
  }
  const sequence = normalSpaces(spaces)
  const at = sequence.findIndex((s) => s.id === activeSpaceId)
  // Neighbours stay mounted (off to the side, clipped): their rows and favicons are ready before a swipe starts, so
  // nothing pops in when one slides into view or when it becomes the current Space.
  const prevSpace = at > 0 ? sequence[at - 1] : undefined
  const nextSpace = at >= 0 ? sequence[at + 1] : undefined
  void swiping

  const newFolder = useCallback((tabIds?: string[]) => {
    void Promise.resolve(latest.current.actions.createFolder(tabIds?.length ? { tabIds } : undefined)).then((id) => {
      if (id) setEditing({ kind: 'folder', id })
    })
  }, [])

  // Main asks for an editor (menu shortcuts and commands). Only the instance that is on screen reacts:
  // the floating copy in the overlay stays mounted while closed.
  useEffect(() => {
    const api = window.browserAPI as typeof window.browserAPI | undefined // absent in the design gallery
    if (!api?.on) return
    return api.on('sidebar:intent', (i) => {
      if (rootRef.current?.closest('.sidebar-float:not(.is-open)')) return
      const cur = latest.current
      if (i.kind === 'newSpace') setEditor({ kind: 'create' })
      else if (i.kind === 'editSpace') setEditor({ kind: 'edit', id: i.spaceId ?? cur.activeSpaceId })
      else if (i.kind === 'newFolder') newFolder()
      else if (i.kind === 'renameTab') {
        const id = i.tabId ?? cur.activeTabId
        if (id) setEditing({ kind: 'tab', id })
      } else if (i.kind === 'renameFolder' && i.folderId) setEditing({ kind: 'folder', id: i.folderId })
    })
  }, [newFolder])

  // A drag in progress keeps a floating sidebar open.
  const dragging = !!drag
  useEffect(() => {
    if (!dragging) return
    latest.current.actions.holdOpen('drag', true)
    return () => latest.current.actions.holdOpen('drag', false)
  }, [dragging])

  // ── rail peek (hold ⌘ over a Space icon) ──
  const [peekId, setPeekId] = useState<string | null>(null)
  const peekLeave = useRef<number | null>(null)
  const railPeek = useMemo(
    () => ({
      id: peekId,
      start: (id: string) => {
        if (peekLeave.current !== null) window.clearTimeout(peekLeave.current)
        peekLeave.current = null
        setPeekId(id === activeSpaceId ? null : id)
      },
      hover: (over: boolean) => {
        if (peekLeave.current !== null) window.clearTimeout(peekLeave.current)
        peekLeave.current = over ? null : window.setTimeout(() => setPeekId(null), RAIL_PEEK_LEAVE_MS)
      },
      end: () => setPeekId(null),
    }),
    [peekId, activeSpaceId],
  )
  useEffect(() => setPeekId(null), [activeSpaceId]) // going somewhere ends the peek
  useEffect(() => {
    if (!peekId) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPeekId(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [peekId])
  const peekSpace = peekId && settings.sidebar.railPeek ? spaces.find((s) => s.id === peekId) : undefined

  const ctx = useMemo<SidebarCtxValue>(
    () => ({ snapshot, actions, extensions, drag, beginDrag, beginFolderDrag, editing, setEditing, openSpaceEditor, newFolder, openMenu, openSnoozePicker, railPeek: settings.sidebar.railPeek ? railPeek : undefined }),
    [snapshot, actions, extensions, drag, beginDrag, beginFolderDrag, editing, openSpaceEditor, newFolder, openMenu, openSnoozePicker, railPeek, settings.sidebar.railPeek],
  )
  const space = spaces.find((s) => s.id === activeSpaceId) ?? spaces[0]
  const view = useMemo(() => buildSpaceView(snapshot, activeSpaceId), [snapshot.tabs, snapshot.folders, activeSpaceId])
  if (sidebar.collapsed || !space) return null

  return (
    <SidebarCtx.Provider value={ctx}>
      <aside
        ref={rootRef}
        className={`sb-root glass-surface${isFocused ? '' : ' unfocused'}`}
        data-side={settings.sidebar.side}
        data-rail={hideRail ? 'hidden' : railOnly ? 'only' : undefined}
        style={{ '--space-tint': space.color } as CSSProperties}
        data-ambient={settings.appearance.ambientSpaces ? '' : undefined}
        aria-label="Sidebar"
        data-edge-hold={drag ? 'drag' : undefined}
      >
        {!hideRail && <SpaceRail />}
        {!railOnly && (
        <div className="sb-col">
          <TabHeader />
          <div className="sb-swipe">
          <div className="sb-track" ref={trackRef}>
          {/* prev / current / next as one keyed list: a switch reuses the pane that was already rendered. */}
          {/* Current first in the DOM (so "the first match" is always the live list); neighbours after, placed by CSS. */}
          {[{ s: space, role: 'current' as const }, prevSpace && { s: prevSpace, role: 'prev' as const }, nextSpace && { s: nextSpace, role: 'next' as const }]
            .filter((x): x is { s: Space; role: 'prev' | 'current' | 'next' } => !!x)
            .map(({ s, role }) => (
              <SpacePane
                key={s.id}
                space={s}
                role={role}
                view={role === 'current' ? view : undefined}
                dir={role === 'current' ? track.dir : undefined}
                bodyProps={
                  role === 'current'
                    ? {
                        onDoubleClick: (e) => {
                          // Double-click on empty sidebar space opens a new tab.
                          const t = e.target as HTMLElement
                          if (!t.closest('[data-dnd-row],button,input,.sb-menu,.sb-pop')) void actions.newTab()
                        },
                        onContextMenu: (e) => {
                          if ((e.target as HTMLElement).closest('[data-dnd-row]')) return
                          const editable = space.kind !== 'inbox' && space.kind !== 'quick'
                          openMenu(e, [
                            { label: 'New Tab', onSelect: () => actions.newTab() },
                            { label: 'New Folder', onSelect: () => newFolder() },
                            { label: 'Edit Space…', disabled: !editable, onSelect: () => openSpaceEditor({ kind: 'edit', id: space.id }) },
                          ])
                        },
                      }
                    : undefined
                }
              />
            ))}
          </div>
          {peekSpace && !railOnly && <PeekPane key={peekSpace.id} space={peekSpace} />}
          </div>
          <SidebarFooter />
          <ResizeHandle />
        </div>
        )}
        {drag && (
          <div className="sb-ghost" ref={ghostRef}>
            <Favicon url={drag.faviconUrl} />
            <span className="sb-title">{drag.label}</span>
          </div>
        )}
        {editor?.kind === 'settings' && (
          <div className="sb-dialog-wrap">
            <SpaceSettings key={editor.id} spaceId={editor.id} onClose={() => setEditor(null)} />
          </div>
        )}
        {editor && editor.kind !== 'settings' && (
          <div className="sb-dialog-wrap">
            <SpaceEditor
              key={editor.kind === 'edit' ? editor.id : 'create'}
              space={editor.kind === 'edit' ? spaces.find((s) => s.id === editor.id && s.kind !== 'inbox' && s.kind !== 'quick') : undefined}
              onClose={() => setEditor(null)}
            />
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
      </aside>
    </SidebarCtx.Provider>
  )
}
