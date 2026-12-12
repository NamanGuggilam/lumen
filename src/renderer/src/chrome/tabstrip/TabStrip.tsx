/**
 * The top tab bar, always drawn above the page card (tabs.layout only decides whether the sidebar lists the tabs too).
 *
 * Pinned sites (Favorites) at the start, as a group behind an arrow: click the arrow to show their icons, click it
 * again to fold them away (a pinned site you opened stays open, and stays in the bar while you are on it). Then
 * locked tabs as icons, then the Space's loose tabs, tab groups and open folders (see shared/tabStrip.ts). A group
 * is a coloured chip followed by its tabs: click the chip to collapse or expand it, right-click it to name, colour,
 * ungroup, close or save it as a folder. Tabs drag to reorder and into or out of a group.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { upNextWhen } from '../../../../shared/calendarSpaces'
import { badgeText, favoriteLabel, homeDomain, type FavoriteView } from '../../../../shared/favorites'
import { DEFAULT_FOLDER_NAME, SPACE_PALETTE, type BrowserSnapshot, type Folder } from '../../../../shared/model'
import type { MenuSpec } from '../../../../shared/ipc'
import { zenClock } from '../../../../shared/zen'
import { buildStrip, dropMove, groupable, tabAge, type DropAt, type StripChip, type StripEntry, type StripFamily, type StripTab } from '../../../../shared/tabStrip'
import { IconCalendar, IconChevron, IconZen, IconClose as IconX, IconFolder, IconPin, IconPanelLeft, IconPlus, IconSubpage, IconVolume } from '../../icons'
import type { SidebarActions } from '../sidebar/actions'
import { buildSpaceView, displayTitle, faviconFor } from '../sidebar/model'
import { Favicon } from '../sidebar/parts'
import { clearTabSelection, copyPickedLinks, pickTab, useTabSelection } from '../tabSelection'
import { useMotionProps, useStripMotion, type Motion } from './motion'
import './tabstrip.css'

/** Names for the group colours (SPACE_PALETTE order), for the colour submenu. */
const COLOR_NAMES = ['Sage', 'Clay', 'Slate', 'Sand', 'Rose', 'Plum', 'Teal', 'Olive', 'Stone', 'Amber', 'Indigo', 'Moss']
const DRAG_START_PX = 5
const PINS_OPEN_KEY = 'lumen.strip.pinsOpen'

interface MenuNode {
  label: string
  disabled?: boolean
  submenu?: MenuNode[]
  run?: () => void
}

type Actions = SidebarActions & { popupMenu(items: MenuSpec[]): Promise<number[] | null> }

/** Native context menu (drawn above the page views); runs the picked item. */
function popup(actions: Actions, items: MenuNode[]): void {
  const spec = (list: MenuNode[]): MenuSpec[] => list.map((it) => ({ label: it.label, disabled: it.disabled, submenu: it.submenu ? spec(it.submenu) : undefined }))
  void actions
    .popupMenu(spec(items))
    .then((path) => {
      let list = items
      let hit: MenuNode | undefined
      for (const i of path ?? []) {
        hit = list[i]
        list = hit?.submenu ?? []
      }
      hit?.run?.()
    })
    .catch(() => {})
}

function Chip({ entry, actions, renaming, onRename, motion }: { entry: StripChip; actions: Actions; renaming: boolean; onRename(on: boolean): void; motion: Motion }) {
  const { folder, open, count } = entry
  const m = useMotionProps(`c:${folder.id}`, motion)
  const [name, setName] = useState(folder.name)
  useEffect(() => setName(folder.name), [folder.name, renaming])
  const label = folder.name || (folder.group ? 'Unnamed group' : DEFAULT_FOLDER_NAME)
  const commit = () => {
    onRename(false)
    if (name.trim() !== folder.name) void actions.renameFolder(folder.id, name.trim())
  }
  const menu = (): MenuNode[] => [
    { label: 'Rename…', run: () => onRename(true) },
    {
      label: 'Colour',
      submenu: SPACE_PALETTE.map((c, i) => ({ label: `${COLOR_NAMES[i] ?? c}${c === folder.color ? '  (current)' : ''}`, run: () => void actions.setFolderStyle(folder.id, { color: c }) })),
    },
    { label: 'New tab in group', run: () => void Promise.resolve(actions.setFolderCollapsed(folder.id, false)).then(() => actions.newTab()) },
    { label: open ? 'Collapse' : 'Expand', run: () => void actions.setFolderCollapsed(folder.id, open) },
    folder.group
      ? { label: 'Save as folder (keep it in the sidebar)', run: () => void actions.setFolderStyle(folder.id, { group: false }) }
      : { label: 'Make it a temporary group', run: () => void actions.setFolderStyle(folder.id, { group: true }) },
    { label: 'Ungroup (keep tabs)', run: () => void actions.deleteFolder(folder.id) },
    { label: 'Close group and its tabs', disabled: count === 0, run: () => void actions.deleteFolder(folder.id, true) },
  ]
  return (
    <div
      {...m.props}
      className={`ts-chip${open ? ' open' : ''}${folder.group ? '' : ' saved'}${m.cls}`}
      style={{ '--chip': folder.color ?? 'var(--text-tertiary)' } as CSSProperties}
      data-testid={motion.leaving ? 'strip-ghost' : 'strip-chip'}
      data-folder-id={folder.id}
      data-open={open ? 'true' : 'false'}
      data-kind={folder.group ? 'group' : 'folder'}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${label}, ${count} ${count === 1 ? 'tab' : 'tabs'}, ${open ? 'expanded' : 'collapsed'}`}
      title={folder.group ? `${label}: click to ${open ? 'collapse' : 'expand'}` : `${label} (folder): click to take it out of the tab bar`}
      onClick={(e) => {
        if (renaming || (e.target as HTMLElement).tagName === 'INPUT') return
        void actions.setFolderCollapsed(folder.id, open)
      }}
      onDoubleClick={() => onRename(true)}
      onKeyDown={(e) => {
        if (renaming || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.setFolderCollapsed(folder.id, open)
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        popup(actions, menu())
      }}
    >
      {!folder.group ? (
        <span className="ts-chip-icon">
          <IconFolder />
        </span>
      ) : (
        <span className="ts-chip-dot" aria-hidden />
      )}
      {renaming ? (
        <input
          className="ts-chip-input"
          autoFocus
          value={name}
          placeholder="Name this group"
          aria-label="Group name"
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            else if (e.key === 'Escape') onRename(false)
          }}
        />
      ) : (
        (folder.name || !open) && (
          <span className="ts-chip-name">
            {folder.name}
            {!open && <span className="ts-chip-count">{folder.name ? ` ${count}` : count}</span>}
          </span>
        )
      )}
    </div>
  )
}

/** The chip of a family (a tab and the tabs opened from it): click to collapse or expand, like a group's chip. */
function FamilyChip({ entry, actions, memberIds, motion }: { entry: StripFamily; actions: Actions; memberIds: string[]; motion: Motion }) {
  const { parent, open, count, color } = entry
  const m = useMotionProps(`f:${parent.id}`, motion)
  const label = displayTitle(parent)
  const toggle = () => void actions.setCollapsed(parent.id, open)
  const menu = (): MenuNode[] => [
    { label: open ? 'Collapse' : 'Expand', run: toggle },
    {
      label: `Close these ${count} tabs`,
      run: () => {
        for (const id of [...memberIds].reverse()) void actions.closeTab(id)
      },
    },
  ]
  return (
    <div
      {...m.props}
      className={`ts-chip family${open ? ' open' : ''}${m.cls}`}
      style={{ '--chip': color } as CSSProperties}
      data-testid={motion.leaving ? 'strip-ghost' : 'strip-family'}
      data-parent-id={parent.id}
      data-open={open ? 'true' : 'false'}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${label} and the tabs opened from it, ${count} tabs, ${open ? 'expanded' : 'collapsed'}`}
      title={`${label} and the tabs opened from it: click to ${open ? 'collapse' : 'expand'}`}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          toggle()
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        popup(actions, menu())
      }}
    >
      <span className="ts-chip-dot" aria-hidden />
      {!open && (
        <span className="ts-chip-name">
          {label}
          <span className="ts-chip-count">{` ${count}`}</span>
        </span>
      )}
    </div>
  )
}

function Tab({
  entry,
  active,
  actions,
  groups,
  drop,
  dragging,
  inSplit,
  selected,
  selection,
  age,
  copyCount,
  onCopyLinks,
  onSelect,
  onClearSelection,
  onPointerDown,
  onRenameGroup,
  motion,
}: {
  motion: Motion
  /** Part of the multi-selection (⌘-click). */
  selected: boolean
  /** The selected tabs that can be grouped (empty unless this tab is one of several selected). */
  selection: string[]
  /** How many tabs are selected in all (subpages and locked tabs included), and copying their links. */
  copyCount: number
  onCopyLinks(): void
  /** ⌘-click or Shift-click: select from the last selected tab to this one. */
  onSelect(): void
  onClearSelection(): void
  entry: StripTab
  /** The tab is one of the panes of the split view. */
  inSplit: boolean
  active: boolean
  actions: Actions
  groups: Folder[]
  /** 0 to 1: how stale the tab is (it fades and narrows). */
  age: number
  drop: 'before' | 'after' | null
  dragging: boolean
  onPointerDown(e: ReactPointerEvent<HTMLDivElement>): void
  onRenameGroup(id: string): void
}) {
  const { tab, locked } = entry
  // A family (a tab and its subpages) is drawn as a group, but it is not a folder: the menus treat its tabs as loose.
  const tint = entry.group
  const group = entry.family ? undefined : entry.group
  const sub = entry.child && !entry.family
  const m = useMotionProps(tab.id, motion)
  const title = displayTitle(tab)
  const many = selected && selection.length > 1
  /** Right-click on one of several selected tabs: act on all of them. */
  const selectionMenu = (): MenuNode[] => [
    {
      label: `New tab group with these ${selection.length} tabs`,
      run: () => void actions.createFolder({ tabIds: selection, group: true }).then((id) => (onClearSelection(), id && onRenameGroup(id))),
    },
    {
      label: `New folder with these ${selection.length} tabs`,
      run: () => void actions.createFolder({ tabIds: selection }).then((id) => (onClearSelection(), id && onRenameGroup(id))),
    },
    {
      label: 'Move to group or folder',
      disabled: groups.length === 0,
      submenu: groups.map((g) => ({
        label: `${g.name || (g.group ? 'Unnamed group' : DEFAULT_FOLDER_NAME)}  (${g.group ? 'group' : 'folder'})`,
        run: () => {
          for (const id of selection) void actions.moveTab(id, { folderId: g.id, index: Number.MAX_SAFE_INTEGER })
          onClearSelection()
        },
      })),
    },
    { label: `Copy links of these ${copyCount} tabs`, run: onCopyLinks },
    {
      label: `Close these ${selection.length} tabs`,
      run: () => {
        for (const id of selection) void actions.closeTab(id)
        onClearSelection()
      },
    },
    { label: 'Clear selection', run: onClearSelection },
  ]
  const menu = (): MenuNode[] => [
    // Two different things: a tab group is temporary and lives only in this bar; a folder is kept in the sidebar.
    {
      label: 'New tab group with this tab',
      disabled: locked || entry.child,
      run: () => void actions.createFolder({ tabIds: [tab.id], group: true }).then((id) => id && onRenameGroup(id)),
    },
    {
      label: 'New folder with this tab',
      disabled: locked || entry.child,
      run: () => void actions.createFolder({ tabIds: [tab.id] }).then((id) => id && onRenameGroup(id)),
    },
    {
      label: 'Move to group or folder',
      disabled: locked || entry.child || groups.filter((g) => g.id !== group?.id).length === 0,
      submenu: groups.filter((g) => g.id !== group?.id).map((g) => ({ label: `${g.name || (g.group ? 'Unnamed group' : DEFAULT_FOLDER_NAME)}  (${g.group ? 'group' : 'folder'})`, run: () => void actions.moveTab(tab.id, { folderId: g.id, index: Number.MAX_SAFE_INTEGER }) })),
    },
    { label: 'Remove from its group or folder', disabled: !group || entry.child, run: () => void actions.moveTab(tab.id, { folderId: null, index: Number.MAX_SAFE_INTEGER }) },
    inSplit
      ? { label: 'Close split view', run: () => void actions.closeSplit() }
      : { label: 'Open in split view', run: () => void actions.openInSplit(tab.id) },
    { label: 'Duplicate', run: () => void actions.duplicateTab(tab.id) },
    { label: tab.muted ? 'Unmute' : 'Mute', run: () => void actions.toggleMute(tab.id) },
    locked ? { label: 'Unlock', run: () => void actions.unlockTab(tab.id) } : { label: 'Lock (keep it as an icon)', disabled: entry.child, run: () => void actions.lockTab(tab.id) },
    { label: 'Add to Favorites', disabled: locked, run: () => void actions.addFavorite({ tabId: tab.id }) },
    { label: 'Close', disabled: locked, run: () => void actions.closeTab(tab.id) },
  ]
  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={active}
      aria-label={entry.child ? `${title} (opened from the tab before it)` : title}
      title={entry.child ? `${title}\nOpened from the tab before it` : title}
      {...m.props}
      data-testid={motion.leaving ? 'strip-ghost' : 'strip-tab'}
      data-child={entry.child ? 'true' : undefined}
      data-tab-id={tab.id}
      data-locked={locked ? 'true' : undefined}
      data-group={group?.id}
      className={['ts-tab', active && 'active', locked && 'locked', sub && 'child', !entry.family && entry.parent && 'parent', !entry.family && entry.lastChild && 'last-child', tint && 'grouped', inSplit && 'in-split', selected && 'selected', dragging && 'dragging', drop && `drop-${drop}`, tab.loading && 'loading', age > 0 && 'aged'].filter(Boolean).join(' ') + m.cls}
      style={tint || age > 0 ? ({ ...(tint ? { '--chip': tint.color ?? 'var(--text-tertiary)' } : {}), ...(age > 0 ? { '--age': age.toFixed(3) } : {}) } as CSSProperties) : undefined}
      data-age={age > 0 ? age.toFixed(2) : undefined}
      data-family={entry.family ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onClick={(e) => {
        // ⌘-click (Ctrl elsewhere) or Shift-click selects a run of tabs; a plain click goes to the tab.
        if (e.metaKey || e.ctrlKey || e.shiftKey) return onSelect()
        onClearSelection()
        void actions.activateTab(tab.id)
      }}
      onAuxClick={(e) => {
        if (e.button === 1 && !locked) void actions.closeTab(tab.id)
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.activateTab(tab.id)
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        popup(actions, many ? selectionMenu() : menu())
      }}
    >
      {/* The active tab runs into the page card below it: these fill the two outward curves at its foot. */}
      <span className="ts-flare l" aria-hidden />
      <span className="ts-flare r" aria-hidden />
      {sub && (
        <span className="ts-sub" aria-hidden>
          <IconSubpage />
        </span>
      )}
      <Favicon url={faviconFor(tab)} />
      {!locked && <span className="ts-title">{title}</span>}
      {tab.audible && !tab.muted && (
        <span className="ts-audio" aria-label="Playing audio">
          <IconVolume />
        </span>
      )}
      {!locked && (
        <button
          type="button"
          className="ts-close"
          tabIndex={-1}
          aria-label={`Close ${title}`}
          title="Close"
          data-testid="strip-close"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            void actions.closeTab(tab.id)
          }}
        >
          <IconX />
        </button>
      )}
    </div>
  )
}

/** A pinned site (a Favorite) in the bar: its icon. Click goes to its tab, or opens it. */
function Pin({ fav, active, actions, enter }: { fav: FavoriteView; active: boolean; actions: Actions; enter: boolean }) {
  // Decided once, when it is first drawn: it grows in when the arrow was just opened.
  const [grow] = useState(enter)
  const label = favoriteLabel(fav)
  const open = () => void actions.openFavorite(fav.id)
  const menu = (): MenuNode[] => [
    { label: `Back to ${homeDomain(fav.url)}`, disabled: !fav.away, run: () => void actions.resetFavorite(fav.id) },
    { label: 'Open in split view', run: () => void actions.splitFavorite(fav.id) },
    { label: 'Unpin', run: () => void actions.removeFavorite(fav.id) },
  ]
  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={active}
      aria-label={label}
      title={label}
      data-testid="strip-pin"
      data-fav-id={fav.id}
      data-awake={fav.tabId ? 'true' : undefined}
      className={['ts-tab', 'locked', 'pin', active && 'active', fav.tabId && 'awake', fav.loading && 'loading', grow && 'enter'].filter(Boolean).join(' ')}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          open()
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        popup(actions, menu())
      }}
    >
      <span className="ts-flare l" aria-hidden />
      <span className="ts-flare r" aria-hidden />
      <Favicon url={faviconFor(fav)} />
      {!!fav.badge && (
        <span className="ts-pin-badge" data-testid="strip-pin-badge" aria-hidden>
          {badgeText(fav.badge)}
        </span>
      )}
      {(fav.media ? fav.media.playing : fav.audible) && <span className="ts-pin-audio" aria-hidden />}
    </div>
  )
}

const entryKey = (e: StripEntry): string => (e.kind === 'tab' ? e.tab.id : e.kind === 'chip' ? `c:${e.folder.id}` : `f:${e.parent.id}`)

export function TabStrip({ snapshot, actions }: { snapshot: BrowserSnapshot; actions: Actions }) {
  const view = useMemo(() => buildSpaceView(snapshot, snapshot.activeSpaceId), [snapshot.tabs, snapshot.folders, snapshot.activeSpaceId])
  const entries = useMemo<StripEntry[]>(() => buildStrip(view), [view])
  const groups = useMemo(() => view.items.flatMap((it) => (it.kind === 'folder' ? [it.node.folder] : [])), [view])
  const [renaming, setRenaming] = useState<string | null>(null)
  const pins = snapshot.favorites ?? []
  // Zen clears the bar down to the tab you are on (settings.zen.hideChrome).
  // In task Zen the bar already holds only the task's tabs, so they all stay in view.
  const calm = !!snapshot.zen && !snapshot.zenTask && snapshot.settings.zen.hideChrome
  // Tabs you have not been on for a while fade and narrow (the time is read when the bar is drawn).
  const fade = snapshot.settings.tabs.fadeIdle
  const now = Date.now()
  // Pinned sites are a group behind an arrow. Folded away, only the one you are on is drawn (it is the active tab).
  const [pinsOpen, setPinsOpen] = useState(() => {
    try {
      return localStorage.getItem(PINS_OPEN_KEY) === '1'
    } catch {
      return false
    }
  })
  const pinsToggled = useRef(false) // the arrow was clicked: pins drawn from now on grow in
  const togglePins = () => {
    pinsToggled.current = true
    setPinsOpen((on) => {
      try {
        localStorage.setItem(PINS_OPEN_KEY, on ? '0' : '1')
      } catch {
        /* not remembered */
      }
      return !on
    })
  }
  const shownPins = pinsOpen ? pins : pins.filter((f) => !!f.tabId && f.tabId === snapshot.activeTabId)
  // The bar is always there; this is whether the sidebar lists the tabs as well.
  const listed = snapshot.settings.tabs.layout !== 'horizontal'
  const [drag, setDrag] = useState<{ id: string; at: DropAt | null } | null>(null)
  // Multi-selection (shared with the sidebar's list): ⌘-click or Shift-click a tab to select every tab from the last
  // selected one (or the tab you are on) to it.
  const picked = useTabSelection()
  const clearPicked = clearTabSelection
  const pick = (id: string) =>
    pickTab(
      entries.flatMap((e) => (e.kind === 'tab' ? [e.tab.id] : [])),
      snapshot.activeTabId,
      id,
    )
  const selection = useMemo(() => groupable(entries, picked.ids), [entries, picked.ids])
  // Every selected tab in bar order (subpages and locked tabs too): what "Copy links" copies.
  const pickedTabs = useMemo(() => entries.flatMap((e) => (e.kind === 'tab' && picked.ids.has(e.tab.id) ? [e.tab] : [])), [entries, picked.ids])
  // Esc, or switching Space, drops the selection; tabs that closed leave it.
  useEffect(() => {
    if (!picked.ids.size) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && clearPicked()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picked.ids.size])
  useEffect(() => clearPicked(), [snapshot.activeSpaceId])
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Motion: tabs grow in and shrink away, and a reorder slides (see motion.ts).
  const { shown } = useStripMotion(entries, entryKey, snapshot.activeSpaceId, rootRef)
  // A Space switch: the new Space's tabs come in from the side they are on in the Space order.
  const spaceIndex = snapshot.spaces.findIndex((sp) => sp.id === snapshot.activeSpaceId)
  const swap = useRef({ id: snapshot.activeSpaceId, index: spaceIndex, dir: 0 })
  if (swap.current.id !== snapshot.activeSpaceId) swap.current = { id: snapshot.activeSpaceId, index: spaceIndex, dir: spaceIndex >= swap.current.index ? 1 : -1 }
  const swapDir = swap.current.dir
  const latest = useRef({ view, actions })
  latest.current = { view, actions }

  // Keep the active tab in view when there are more tabs than fit.
  useEffect(() => {
    rootRef.current?.querySelector('.ts-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [snapshot.activeTabId, entries.length])

  const beginDrag = (e: ReactPointerEvent<HTMLDivElement>, entry: StripTab) => {
    // A ⌘-click or Shift-click selects; it never starts a drag (a hand that moves a little must not lose the click).
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    if (e.button !== 0 || entry.locked || entry.child || (e.target as HTMLElement).closest('button')) return
    const id = entry.tab.id
    const x0 = e.clientX
    let moved = false
    const hit = (x: number, y: number): DropAt | null => {
      const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-tab-id]')
      if (!el || el.dataset.tabId === id || el.dataset.locked) return null
      const r = el.getBoundingClientRect()
      return { targetId: el.dataset.tabId!, edge: x < r.left + r.width / 2 ? 'before' : 'after' }
    }
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_START_PX) return
      moved = true
      setDrag({ id, at: hit(ev.clientX, ev.clientY) })
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      setDrag(null)
      if (!moved || ev.type === 'pointercancel') return
      const at = hit(ev.clientX, ev.clientY)
      const to = at && dropMove(latest.current.view, id, at)
      if (to) void latest.current.actions.moveTab(id, { parentId: null, folderId: to.folderId, index: to.index })
      // The click that follows a drag must not activate the tab.
      window.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true })
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
  }

  return (
    <div className={`ts-root${snapshot.split ? '' : ' join'}${calm ? ' zen' : ''}`} ref={rootRef} role="tablist" aria-label="Tabs" data-testid="tab-strip" data-dragging={drag ? 'true' : undefined}>
      <button
        type="button"
        className={`ts-btn${listed ? ' on' : ''}`}
        title={listed ? 'The sidebar lists your tabs too: click to keep only Favorites and folders there' : 'Also list the tabs in the sidebar'}
        aria-label="Also list the tabs in the sidebar"
        aria-pressed={listed}
        data-testid="strip-layout"
        onClick={() => void actions.runCommand?.('tabs.toggleLayout')}
      >
        <IconPanelLeft />
      </button>
      {pins.length > 0 && (
        <>
          <button
            type="button"
            className={`ts-chip ts-pins-chip${pinsOpen ? ' open' : ''}`}
            title={pinsOpen ? 'Hide pinned sites' : 'Show pinned sites'}
            aria-label="Pinned sites"
            aria-expanded={pinsOpen}
            data-testid="strip-pins-toggle"
            data-open={pinsOpen ? 'true' : 'false'}
            onClick={togglePins}
          >
            <span className="ts-chip-icon">
              <IconPin />
            </span>
            <span className="ts-chip-count">{pins.length}</span>
            <span className="ts-pins-arrow" aria-hidden>
              <IconChevron />
            </span>
          </button>
          {shownPins.length > 0 && (
            <div className="ts-pins" role="group" aria-label="Pinned" data-testid="strip-pins">
              {shownPins.map((f) => (
                <Pin key={f.id} fav={f} active={!!f.tabId && f.tabId === snapshot.activeTabId} actions={actions} enter={pinsToggled.current} />
              ))}
            </div>
          )}
          <span className="ts-sep" aria-hidden />
        </>
      )}
      <div
        // Keyed by Space: a switch draws a fresh list, which slides in (the colour behind it washes over in step).
        key={snapshot.activeSpaceId ?? ''}
        className={`ts-scroll${swapDir ? ' swap' : ''}`}
        style={{ '--ts-dir': swapDir } as CSSProperties}
        data-swap={swapDir || undefined}
        ref={scrollRef}
        // A plain (vertical) wheel or two-finger scroll moves the bar sideways.
        onWheel={(e) => {
          if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scrollRef.current.scrollLeft += e.deltaY
        }}
      >
        {shown.map(({ item: e, key, motion }) =>
          e.kind === 'family' ? (
            <FamilyChip
              key={key}
              entry={e}
              actions={actions}
              motion={motion}
              memberIds={[e.parent.id, ...view.items.flatMap((it) => (it.kind === 'tab' && it.node.tab.id === e.parent.id ? it.node.children.map((c) => c.id) : []))]}
            />
          ) : e.kind === 'chip' ? (
            <Chip key={key} entry={e} actions={actions} motion={motion} renaming={renaming === e.folder.id} onRename={(on) => setRenaming(on ? e.folder.id : null)} />
          ) : (
            <Tab
              key={key}
              entry={e}
              motion={motion}
              active={e.tab.id === snapshot.activeTabId}
              actions={actions}
              groups={groups}
              age={fade && !e.locked && e.tab.id !== snapshot.activeTabId && !e.tab.audible ? tabAge(e.tab.lastFocusedAt, now, snapshot.settings.tabs.fadeAfterDays) : 0}
              dragging={drag?.id === e.tab.id}
              inSplit={!!snapshot.split?.tabIds.includes(e.tab.id)}
              selected={picked.ids.has(e.tab.id)}
              selection={picked.ids.has(e.tab.id) ? selection : []}
              copyCount={pickedTabs.length}
              onCopyLinks={() => copyPickedLinks(pickedTabs)}
              onSelect={() => pick(e.tab.id)}
              onClearSelection={clearPicked}
              drop={drag?.at?.targetId === e.tab.id ? drag.at.edge : null}
              onPointerDown={(ev) => beginDrag(ev, e)}
              onRenameGroup={setRenaming}
            />
          ),
        )}
      </div>
      {/* Outside the scrolling part, so it is always in reach however many tabs there are. */}
      <button type="button" className="ts-btn ts-new" title="New tab" aria-label="New tab" data-testid="strip-new" onClick={() => void actions.newTab()}>
        <IconPlus />
      </button>
      {/* Empty space at the end moves the window (an empty leaf: see dragRegions.spec). */}
      <div className="ts-drag" aria-hidden />
      {/* Zen is on: say so, and offer the way out. (The bar is cleared down to the tab you are on while it is.) */}
      {snapshot.zen && (
        <button type="button" className="ts-zen" title={snapshot.zenTask ? `Zen for “${snapshot.zenTask}”: only its tabs and sites are open. Click to turn it off.` : 'Zen is on: distracting sites rest. Click to turn it off.'} data-testid="strip-zen" onClick={() => void actions.runCommand?.('zen.toggle')}>
          <IconZen />
          <span className="ts-zen-name">{snapshot.zenTask ? `Zen: ${snapshot.zenTask}` : 'Zen'}</span>
          <ZenMinutes clock={snapshot.zenClock ?? null} />
        </button>
      )}
      {/* Live clippings: pieces of pages, kept up to date. Click opens the page; right-click refreshes or removes. */}
      {(snapshot.clippings ?? []).map((c) => (
        <button
          key={c.id}
          type="button"
          className={`ts-clip${c.missing ? ' missing' : ''}`}
          title={`${c.title || c.url}\n${c.missing ? 'Not found on the page when last read' : `Read ${new Date(c.updatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`}`}
          data-testid="strip-clip"
          data-clip-id={c.id}
          data-missing={c.missing ? 'true' : undefined}
          onClick={() => void actions.openClipping?.(c.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            popup(actions, [
              { label: 'Open its page', run: () => void actions.openClipping?.(c.id) },
              { label: 'Refresh now', run: () => void actions.refreshClipping?.(c.id) },
              { label: 'Remove', run: () => void actions.removeClipping?.(c.id) },
            ])
          }}
        >
          <Favicon url={faviconFor({ url: c.url })} />
          <span className="ts-clip-text">{c.text}</span>
        </button>
      ))}
      {/* Calendar Spaces: the event under way or coming up. Click goes to the Space that matches it. */}
      {snapshot.upNext && (
        <button
          type="button"
          className="ts-next"
          title={snapshot.upNext.spaceName ? `${snapshot.upNext.title}\nClick to switch to ${snapshot.upNext.spaceName}` : snapshot.upNext.title}
          data-testid="strip-next"
          data-space-id={snapshot.upNext.spaceId}
          disabled={!snapshot.upNext.spaceId || snapshot.upNext.spaceId === snapshot.activeSpaceId}
          onClick={() => snapshot.upNext?.spaceId && void actions.activateSpace(snapshot.upNext.spaceId)}
        >
          <IconCalendar />
          <span className="ts-next-title">{snapshot.upNext.title || 'Event'}</span>
          <span className="ts-next-when">{upNextWhen(snapshot.upNext, now, (at) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}</span>
        </button>
      )}
    </div>
  )
}

/** The Zen session's minutes (left in a timed session, else in), refreshed a few times a minute. */
function ZenMinutes({ clock }: { clock: { since: number; until: number | null } | null }): React.ReactElement | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!clock) return
    setNow(Date.now())
    const t = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(t)
  }, [clock])
  const text = clock ? zenClock(clock.since, clock.until, now) : ''
  return text ? (
    <span className="ts-zen-time" data-testid="strip-zen-time">
      {text}
    </span>
  ) : null
}
