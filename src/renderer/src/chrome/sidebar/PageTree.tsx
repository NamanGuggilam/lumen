import { SidebarExtras } from './Extras'
import { savedFolders } from '../../../../shared/tabStrip'
import { useEffect, useRef, useState } from 'react'
import type { Folder, TabView } from '../../../../shared/model'
import { IconChevron, IconDone, IconFolder, IconFolderSmart, IconFolderPlus, IconGrip, IconLock, IconMore, IconPin, IconPlus, IconReturn, IconSplit, IconUnlock, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar, type MenuItem } from './context'
import { useHold } from './menu'
import { tabAge } from '../../../../shared/tabStrip'
import { clearTabSelection, copyPickedLinks, pickedOf, pickTab, useTabSelection } from '../tabSelection'
import { CLICK_DELAY_MS, canIndent, displayTitle, faviconFor, isAwayFromHome, tabCountLabel, type FolderNode, type SpaceView, type TreeNode } from './model'
import { DEFAULT_FOLDER_NAME } from '../../../../shared/model'
import { parseRules } from '../../../../shared/smartFolders'
import { Favicon, RenameInput, moveToFolderItem, moveToSpaceItem, snoozeItem } from './parts'

interface RowProps {
  tab: TabView
  view: SpaceView
  /** Index among siblings (top level incl. folders, a folder's tabs, or inside the parent). */
  index: number
  parent?: { id: string; index: number }
  /** Folder the tab sits in. */
  folderId?: string | null
  topId: string
  topIndex: number
  childCount?: number
  lastChildId?: string | null
  collapsed?: boolean
  /** In the locked block at the top of the list: a locked row or a subpage of one. */
  lockedBlock?: boolean
}

function TabRow({ tab, view, index, parent, folderId = null, topId, topIndex, childCount = 0, lastChildId = null, collapsed = false, lockedBlock = false }: RowProps) {
  const { snapshot, actions, drag, beginDrag, openMenu, openSnoozePicker, editing, setEditing, newFolder } = useSidebar()
  const rowRef = useRef<HTMLDivElement>(null)
  const [doing, setDoing] = useState(false)
  const renaming = editing?.kind === 'tab' && editing.id === tab.id
  useHold('rename', renaming)
  const active = tab.id === snapshot.activeTabId
  const display = snapshot.settings.sidebar.titleDisplay
  const target = drag?.target && (drag.target.zone === 'tree' || drag.target.zone === 'locked') ? drag.target : null
  const edge = target?.anchorId === tab.id ? target.edge : null
  const label = displayTitle(tab)
  const locked = tab.pinned
  const away = isAwayFromHome(tab)
  const inSplit = !!snapshot.split?.tabIds.includes(tab.id)
  const isParent = !parent && childCount > 0
  // A tab you have not been on for a while fades (the bar narrows it too).
  const age = snapshot.settings.tabs.fadeIdle && !active && !locked && !tab.audible ? tabAge(tab.lastFocusedAt, Date.now(), snapshot.settings.tabs.fadeAfterDays) : 0
  const folders = snapshot.folders.filter((f) => f.spaceId === tab.spaceId)
  // Multi-selection (shared with the tab bar): ⌘-click or Shift-click selects every row from the last selected one
  // (or the tab you are on) to this one. Locked tabs and subpages cannot go into a group or folder, so they are left out.
  const picked = useTabSelection()
  const selected = picked.ids.has(tab.id)
  const selection = selected ? snapshot.tabs.filter((t) => picked.ids.has(t.id) && t.spaceId === tab.spaceId && !t.pinned && !t.parentId).map((t) => t.id) : []
  const many = selection.length > 1
  const pick = () => {
    const rows = [...(rowRef.current?.closest('[data-dnd-list]') ?? document).querySelectorAll<HTMLElement>('[data-testid="tab-row"]')]
    pickTab(rows.map((r) => r.dataset.dndRow!), snapshot.activeTabId, tab.id)
  }
  /** Every selected tab of this list, in the order the rows are shown (subpages and locked tabs too). */
  const rowTabs = () => {
    const ids = [...(rowRef.current?.closest('[data-dnd-list]') ?? document).querySelectorAll<HTMLElement>('[data-testid="tab-row"]')].map((r) => r.dataset.dndRow!)
    const byId = new Map(snapshot.tabs.map((t) => [t.id, t]))
    return pickedOf([...new Set(ids)].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])))
  }
  const selectionMenu = (): MenuItem[] => [
    { label: `New tab group with these ${selection.length} tabs`, onSelect: () => (clearTabSelection(), void actions.createFolder({ tabIds: selection, group: true })) },
    { label: `New folder with these ${selection.length} tabs`, onSelect: () => (clearTabSelection(), newFolder(selection)) },
    {
      label: 'Move to group or folder',
      disabled: folders.length === 0,
      onSelect: () => {},
      submenu: folders.map((f) => ({
        label: `${f.name || (f.group ? 'Unnamed group' : DEFAULT_FOLDER_NAME)}  (${f.group ? 'group' : 'folder'})`,
        onSelect: () => {
          for (const id of selection) void actions.moveTab(id, { parentId: null, folderId: f.id, index: Number.MAX_SAFE_INTEGER })
          clearTabSelection()
        },
      })),
    },
    { label: `Copy links of these ${rowTabs().length} tabs`, onSelect: () => copyPickedLinks(rowTabs()) },
    {
      label: `Close these ${selection.length} tabs`,
      danger: true,
      onSelect: () => {
        for (const id of selection) void actions.closeTab(id)
        clearTabSelection()
      },
    },
    { label: 'Clear selection', onSelect: clearTabSelection },
  ]

  const startRename = () => setEditing({ kind: 'tab', id: tab.id })
  const stopRename = () => setEditing(null)
  const commitRename = (value: string) => {
    stopRename()
    const next = value.trim()
    if (next === label) return
    // Empty (or back to the page's own title) clears the custom title.
    void actions.renameTab(tab.id, next === '' || next === tab.title ? null : next)
  }

  // Done: strike the title through, fade the row (both on token durations), then archive once they finish.
  useEffect(() => {
    if (!doing) return
    let live = true
    const raf = requestAnimationFrame(() => {
      const anims = rowRef.current?.getAnimations({ subtree: true }) ?? []
      void Promise.allSettled(anims.map((a) => a.finished)).then(() => live && void actions.doneTab(tab.id))
    })
    return () => {
      live = false
      cancelAnimationFrame(raf)
    }
  }, [doing, actions, tab.id])

  const splitItems: MenuItem[] = inSplit
    ? [
        { label: 'Swap sides', onSelect: () => actions.swapSplit() },
        { label: 'Close split view', onSelect: () => actions.closeSplit() },
      ]
    : [{ label: 'Open in split view', onSelect: () => actions.openInSplit(tab.id) }]
  // Favorites exist for non-private Spaces only (private ones have no profile to share them through).
  const space = snapshot.spaces.find((s) => s.id === tab.spaceId)
  const favoriteItem: MenuItem[] = space && !space.private && space.kind !== 'quick' ? [{ label: 'Pin Tab (to the top)', onSelect: () => actions.addFavorite({ tabId: tab.id }) }] : []
  const readLaterItem: MenuItem[] = space && !space.private ? [{ label: 'Save to Read Later', onSelect: () => actions.saveReadLater(tab.id) }] : []
  const lockedMenu = (): MenuItem[] => [
    { label: 'Unlock', onSelect: () => actions.unlockTab(tab.id) },
    { label: 'Rename', onSelect: startRename },
    ...(tab.customTitle ? [{ label: 'Reset to site title', onSelect: () => actions.renameTab(tab.id, null) }] : []),
    { label: 'Duplicate', onSelect: () => actions.duplicateTab(tab.id) },
    { label: 'Back to locked URL', disabled: !away, onSelect: () => actions.returnHome(tab.id) },
    ...favoriteItem,
    ...readLaterItem,
    moveToSpaceItem(snapshot, tab, actions),
    ...splitItems,
    { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
  ]
  const looseMenu = (at: { x: number; y: number }): MenuItem[] => [
    { label: 'Lock', onSelect: () => actions.lockTab(tab.id) },
    { label: 'Rename', onSelect: startRename },
    ...(tab.customTitle ? [{ label: 'Reset to site title', onSelect: () => actions.renameTab(tab.id, null) }] : []),
    { label: 'Duplicate', onSelect: () => actions.duplicateTab(tab.id) },
    ...(parent ? [] : favoriteItem),
    ...readLaterItem,
    parent
      ? { label: 'Move out of subpage', onSelect: () => actions.outdentTab(tab.id) }
      : { label: 'Make subpage', disabled: !canIndent(view, tab.id), onSelect: () => actions.indentTab(tab.id) },
    ...(parent ? [] : [moveToFolderItem(folders, tab, actions, view), { label: 'New Folder with this tab', onSelect: () => newFolder([tab.id]) }, { label: 'New tab group with this tab', onSelect: () => void actions.createFolder({ tabIds: [tab.id], group: true }) }]),
    moveToSpaceItem(snapshot, tab, actions),
    snoozeItem(tab, actions, openSnoozePicker, at),
    { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
    ...splitItems,
    { label: 'Done', onSelect: () => setDoing(true) },
    { label: 'Close without archiving', danger: true, onSelect: () => actions.closeTab(tab.id) },
  ]
  const menu = (at: { x: number; y: number }): MenuItem[] => (locked ? lockedMenu() : looseMenu(at))

  return (
    <div
      ref={rowRef}
      role="tab"
      tabIndex={0}
      aria-selected={active}
      aria-expanded={isParent ? !collapsed : undefined}
      title={display === 'favicon-only' || display === 'truncate' ? label + '\n' + tab.url : tab.url}
      data-dnd-row={tab.id}
      data-kind="tab"
      data-testid="tab-row"
      data-locked={lockedBlock}
      data-folder-id={folderId ?? ''}
      data-top-id={topId}
      data-top-index={topIndex}
      data-parent-id={parent?.id ?? ''}
      data-parent-index={parent?.index ?? ''}
      data-index={index}
      data-has-children={isParent}
      style={age > 0 ? ({ '--age': age.toFixed(3) } as React.CSSProperties) : undefined}
      data-collapsed={collapsed}
      data-count={childCount}
      data-last-child={lastChildId ?? ''}
      className={[
        'sb-row',
        'title-' + display,
        active && 'active',
        selected && 'selected',
        parent && 'indent',
        locked && 'locked',
        folderId && 'in-folder',
        !tab.live && 'asleep',
        age > 0 && 'aged',
        drag?.tabId === tab.id && 'dragging',
        doing && 'is-done',
        edge === 'before' && 'drop-before',
        edge === 'after' && 'drop-after',
        edge === 'into' && 'drop-into',
      ]
        .filter(Boolean)
        .join(' ')}
      data-selected={selected ? 'true' : undefined}
      onClick={(e) => {
        if (renaming || doing) return
        if (e.metaKey || e.ctrlKey || e.shiftKey) return pick()
        clearTabSelection()
        void actions.activateTab(tab.id)
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button,input')) startRename()
      }}
      onKeyDown={(e) => {
        // Focus activation only (Enter/Space on a focused row, like a button); every action shortcut is a ⌘ command.
        if (renaming || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.activateTab(tab.id)
        }
      }}
      onPointerDown={(e) => {
        // A ⌘-click or Shift-click selects; it never starts a drag.
        if (!renaming && !(e.metaKey || e.ctrlKey || e.shiftKey)) beginDrag(e, tab)
      }}
      onContextMenu={(e) => openMenu(e, many ? selectionMenu() : menu({ x: e.clientX, y: e.clientY }))}
    >
      {(parent || folderId) && (
        <span className="sb-grip" aria-hidden data-testid="subpage-grip">
          <IconGrip />
        </span>
      )}
      {/* SigmaOS-style: a collapsed page shows ▸ in place of its icon; an open one shows its icon, and ▾ on hover. */}
      <span className={'sb-icon-slot' + (isParent ? ' has-children' : '') + (isParent && collapsed ? ' is-collapsed' : '')}>
        {!(isParent && collapsed) && <Favicon url={faviconFor(tab)} />}
        {isParent && (
          <button
            className={'sb-chevron' + (collapsed ? '' : ' open')}
            tabIndex={-1}
            aria-label={collapsed ? 'Expand subpages' : 'Collapse subpages'}
            onClick={(e) => {
              e.stopPropagation()
              void actions.setCollapsed(tab.id, !collapsed)
            }}
          >
            <IconChevron />
          </button>
        )}
      </span>
      {renaming ? (
        <RenameInput initial={label} label="Page name" onCommit={commitRename} onCancel={stopRename} />
      ) : (
        display !== 'favicon-only' && (
          <span className="sb-title">
            {label}
            {isParent && collapsed && <span className="sb-folder-count"> ({tabCountLabel(childCount)})</span>}
          </span>
        )
      )}
      {away && <span className="sb-away-dot" aria-label="Away from locked URL" />}
      {inSplit && (
        <span className="sb-split" title="In split view" aria-label="In split view">
          <IconSplit />
        </span>
      )}
      <span className="sb-actions">
        {(tab.audible || tab.muted) && (
          <button
            className="sb-act sb-act-sound"
            tabIndex={-1}
            title={tab.muted ? 'Unmute tab' : 'Mute tab'}
            onClick={(e) => {
              e.stopPropagation()
              void actions.toggleMute(tab.id)
            }}
          >
            {tab.muted ? <IconVolumeOff /> : <IconVolume />}
          </button>
        )}
        {!parent && space && !space.private && space.kind !== 'quick' && (
          <button
            className="sb-act sb-act-hover"
            data-act="pin"
            tabIndex={-1}
            title="Pin to the top"
            aria-label="Pin"
            onClick={(e) => {
              e.stopPropagation()
              void actions.addFavorite({ tabId: tab.id })
            }}
          >
            <IconPin />
          </button>
        )}
        <button
          className="sb-act sb-act-hover"
          data-act="more"
          tabIndex={-1}
          title="More"
          aria-label="More"
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, menu({ x: e.clientX, y: e.clientY }))}
        >
          <IconMore />
        </button>
        {locked ? (
          <>
            {away && (
              <button
                className="sb-act sb-act-hover"
                data-act="home"
                tabIndex={-1}
                title="Back to locked URL"
                aria-label="Back to locked URL"
                onClick={(e) => {
                  e.stopPropagation()
                  void actions.returnHome(tab.id)
                }}
              >
                <IconReturn />
              </button>
            )}
            <button
              className="sb-act sb-act-lock"
              data-act="unlock"
              data-testid="lock-icon"
              tabIndex={-1}
              title="Locked. Click to unlock"
              aria-label="Unlock"
              onClick={(e) => {
                e.stopPropagation()
                void actions.unlockTab(tab.id)
              }}
            >
              <span className="sb-lock-shut">
                <IconLock />
              </span>
              <span className="sb-lock-open">
                <IconUnlock />
              </span>
            </button>
          </>
        ) : (
          <>
            <button
              className="sb-act sb-act-hover"
              data-act="lock"
              tabIndex={-1}
              title="Lock"
              aria-label="Lock"
              onClick={(e) => {
                e.stopPropagation()
                void actions.lockTab(tab.id)
              }}
            >
              <IconLock />
            </button>
            <button
              className="sb-act sb-act-hover"
              data-act="done"
              tabIndex={-1}
              title="Done: move to Archive"
              aria-label="Done"
              onClick={(e) => {
                e.stopPropagation()
                setDoing(true)
              }}
            >
              <IconDone />
            </button>
          </>
        )}
      </span>
      {active && (
        <span
          className={'sb-progress ' + (tab.loading ? 'loading' : 'done')}
          style={{ transform: 'scaleX(' + (tab.loading ? tab.progress : 1) + ')' }}
        />
      )}
    </div>
  )
}

function FolderRow({ node, index, topBar = false }: { node: FolderNode; index: number; topBar?: boolean }) {
  const { actions, drag, beginFolderDrag, openMenu, editing, setEditing } = useSidebar()
  const { folder } = node
  const open = !folder.collapsed
  const renaming = editing?.kind === 'folder' && editing.id === folder.id
  const editingRules = editing?.kind === 'folderRules' && editing.id === folder.id
  const smart = !!folder.rules?.length
  useHold('rename', renaming || editingRules)
  const target = drag?.target?.zone === 'tree' ? drag.target : null
  const edge = target?.anchorId === folder.id ? target.edge : null
  const into = target?.folderId === folder.id && target.edge === 'into'
  const click = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (click.current && clearTimeout(click.current)), [])
  const toggle = () => void actions.setFolderCollapsed(folder.id, open)
  const commit = (value: string) => {
    setEditing(null)
    const next = value.trim()
    if (next && next !== folder.name) void actions.renameFolder(folder.id, next)
  }
  const menu = (): MenuItem[] => [
    { label: 'Rename', onSelect: () => setEditing({ kind: 'folder', id: folder.id }) },
    { label: smart ? 'Smart folder: edit sites…' : 'Make smart folder (collect sites)…', onSelect: () => setEditing({ kind: 'folderRules', id: folder.id }) },
    ...(smart ? [{ label: 'Stop collecting (plain folder)', onSelect: () => void actions.setFolderRules(folder.id, []) }] : []),
    { label: topBar ? (open ? 'Take out of the tab bar' : 'Open in the tab bar') : open ? 'Collapse' : 'Expand', onSelect: toggle },
    ...(folder.group
      ? [{ label: 'Save as folder', onSelect: () => void actions.setFolderStyle(folder.id, { group: false }) }]
      : [{ label: 'Make it a temporary tab group', onSelect: () => void actions.setFolderStyle(folder.id, { group: true }) }]),
    { label: 'Delete folder (keep tabs)', onSelect: () => actions.deleteFolder(folder.id) },
    { label: 'Delete folder and close tabs', danger: true, disabled: node.tabCount === 0, onSelect: () => actions.deleteFolder(folder.id, true) },
  ]
  return (
    <div
      role="treeitem"
      aria-expanded={open}
      tabIndex={0}
      data-dnd-row={folder.id}
      data-kind="folder"
      data-testid="folder-row"
      data-top-id={folder.id}
      data-top-index={index}
      data-index={index}
      data-collapsed={!open}
      data-group={folder.group ? 'true' : undefined}
      data-in-bar={topBar && open ? 'true' : undefined}
      data-count={node.nodes.length}
      data-parent-id=""
      data-has-children={node.nodes.length > 0}
      className={['sb-row', 'sb-folder', topBar && open && 'in-bar', folder.group && 'is-group', drag?.tabId === folder.id && 'dragging', edge === 'before' && 'drop-before', edge === 'after' && 'drop-after', into && 'drop-into'].filter(Boolean).join(' ')}
      onClick={(e) => {
        if (renaming || editingRules || (e.target as HTMLElement).closest('input,[data-act]')) return
        if (click.current) clearTimeout(click.current)
        click.current = setTimeout(toggle, CLICK_DELAY_MS)
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button,input')) return
        if (click.current) clearTimeout(click.current)
        setEditing({ kind: 'folder', id: folder.id })
      }}
      onKeyDown={(e) => {
        if (renaming || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          toggle()
        }
      }}
      onPointerDown={(e) => {
        if (!renaming && !editingRules) beginFolderDrag(e, folder)
      }}
      onContextMenu={(e) => openMenu(e, menu())}
    >
      <span className={'sb-icon-slot has-children' + (open ? '' : ' is-collapsed')}>
        {open && <span className="sb-favicon">{smart ? <IconFolderSmart /> : <IconFolder />}</span>}
        <button
          className={'sb-chevron' + (open ? ' open' : '')}
          tabIndex={-1}
          aria-label={open ? 'Collapse folder' : 'Expand folder'}
          data-act="chevron"
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
        >
          <IconChevron />
        </button>
      </span>
      {renaming ? (
        <RenameInput initial={folder.name} label="Folder name" onCommit={commit} onCancel={() => setEditing(null)} />
      ) : editingRules ? (
        <RenameInput
          initial={folder.rules?.join(', ') ?? ''}
          label={`Sites ${folder.name || DEFAULT_FOLDER_NAME} collects`}
          placeholder="arxiv.org, github.com/you"
          onCommit={(v) => {
            setEditing(null)
            void actions.setFolderRules(folder.id, parseRules(v))
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <span className="sb-title" data-testid="folder-title" title={smart ? `Smart folder: collects ${folder.rules!.join(', ')}` : undefined}>
          {folder.name || (folder.group ? 'Tab group' : DEFAULT_FOLDER_NAME)}
          {(!open || topBar) && <span className="sb-folder-count"> ({tabCountLabel(node.tabCount)})</span>}
        </span>
      )}
      <span className="sb-actions">
        <button className="sb-act sb-act-hover" data-act="more" tabIndex={-1} title="More" aria-label="Folder menu" aria-haspopup="menu" onClick={(e) => openMenu(e, menu())}>
          <IconMore />
        </button>
      </span>
    </div>
  )
}

function Group({ node, view, index, folder, topId, topIndex, lockedBlock = false }: { node: TreeNode; view: SpaceView; index: number; folder?: Folder; topId: string; topIndex: number; lockedBlock?: boolean }) {
  const { tab, children } = node
  const collapsed = !!tab.collapsed && children.length > 0
  const lastChildId = children[children.length - 1]?.id ?? null
  return (
    <div role="group">
      <TabRow tab={tab} view={view} index={index} folderId={folder?.id ?? null} topId={topId} topIndex={topIndex} childCount={children.length} lastChildId={lastChildId} collapsed={collapsed} lockedBlock={lockedBlock} />
      {!collapsed &&
        children.map((c, j) => (
          <TabRow key={c.id} tab={c} view={view} index={j} folderId={folder?.id ?? null} parent={{ id: tab.id, index }} topId={topId} topIndex={topIndex} lastChildId={lastChildId} lockedBlock={lockedBlock} />
        ))}
    </div>
  )
}

/**
 * The one list (SigmaOS layout): locked rows first (lock at the right edge, optional subpages), then folders and
 * loose tabs merged by order, then a muted "+ New Page" with a New Folder button.
 */
/** `extras`: this is the Space on screen (not a neighbour kept ready, nor a peek): it also shows the extra sections. */
export function PageTree({ view, extras = false }: { view: SpaceView; extras?: boolean }) {
  const { actions, drag, openMenu, newFolder, snapshot } = useSidebar()
  // Tabs across the top: the sidebar keeps what persists. Locked tabs and saved folders stay here; loose tabs and
  // tab groups are in the tab bar. A folder opened here shows its tabs in the bar as a group (not inline).
  const topBar = snapshot.settings.tabs.layout === 'horizontal'
  const end = drag?.target?.zone === 'tree' && drag.target.edge === 'end'
  const lockDrop = drag?.target?.zone === 'locked' && drag.target.edge === 'end'

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Arrow keys only move focus between rows (no action).
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-dnd-row]')]
    const i = rows.indexOf(document.activeElement as HTMLElement)
    const next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)]
    if (next) {
      e.preventDefault()
      next.focus()
    }
  }

  return (
    <div className="sb-scroll no-drag" data-dnd-list data-top-count={view.items.length} onKeyDown={onKeyDown}>
      {/* One list like SigmaOS: locked pages first (lock at the right), then folders and pages, then "+ New Page". */}
      {view.lockedNodes.length > 0 && (
        <div role="tree" aria-orientation="vertical" aria-label="Locked pages" data-testid="locked-section">
          {view.lockedNodes.map((n, i) => (
            <Group key={n.tab.id} node={n} view={view} index={i} topId={n.tab.id} topIndex={i} lockedBlock />
          ))}
        </div>
      )}
      <div role="tree" aria-orientation="vertical" aria-label="Tabs">
        {drag && !drag.isFolder && view.lockedNodes.length === 0 && (
          <div className={'sb-lock-drop' + (lockDrop ? ' over' : '')} data-dnd-lock-empty>
            <IconLock />
            Drop here to lock
          </div>
        )}
        {topBar && (
          <div className="sb-section-label caps" data-testid="folders-label">
            Folders
          </div>
        )}
        {view.items.map((it, i) =>
          it.kind === 'tab' ? (
            topBar ? null : <Group key={it.node.tab.id} node={it.node} view={view} index={i} topId={it.node.tab.id} topIndex={i} />
          ) : topBar && it.node.folder.group ? null : (
            <div key={it.node.folder.id} role="group" className={'sb-folder-group' + (topBar ? ' in-bar' : '')} style={it.node.folder.color ? ({ '--chip': it.node.folder.color } as React.CSSProperties) : undefined}>
              <FolderRow node={it.node} index={i} topBar={topBar} />
              {!topBar &&
                !it.node.folder.collapsed &&
                it.node.nodes.map((n, j) => <Group key={n.tab.id} node={n} view={view} index={j} folder={it.node.folder} topId={it.node.folder.id} topIndex={i} />)}
            </div>
          ),
        )}
        {topBar && savedFolders(view.items).length === 0 && (
          <div className="sb-empty-note" data-testid="folders-empty">
            No folders yet. Make one with the folder button below, or right-click a tab in the bar. Folders stay here; tab groups live only in the tab bar.
          </div>
        )}
      </div>
      {topBar && extras && <SidebarExtras />}
      <div className={'sb-tail' + (end ? ' drop-end' : '')}>
        <button className="sb-row sb-newtab" data-testid="new-tab-row" onClick={() => actions.newTab()}>
          <span className="sb-favicon">
            <IconPlus />
          </span>
          <span className="sb-title">New Page</span>
        </button>
        <button className="sb-act sb-newfolder" title="New Folder" aria-label="New Folder" data-testid="header-plus" onClick={() => newFolder()}>
          <IconFolderPlus />
        </button>
      </div>
    </div>
  )
}
