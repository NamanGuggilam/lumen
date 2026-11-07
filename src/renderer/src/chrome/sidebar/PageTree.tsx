import { useEffect, useRef, useState } from 'react'
import type { Folder, TabView } from '../../../../shared/model'
import { IconChevron, IconDone, IconFolder, IconLock, IconMore, IconPlus, IconSplit, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar, type MenuItem } from './context'
import { useHold } from './menu'
import { CLICK_DELAY_MS, canIndent, displayTitle, faviconFor, tabCountLabel, type FolderNode, type SpaceView, type TreeNode } from './model'
import { DEFAULT_FOLDER_NAME } from '../../../../shared/model'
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
}

function TabRow({ tab, view, index, parent, folderId = null, topId, topIndex, childCount = 0, lastChildId = null, collapsed = false }: RowProps) {
  const { snapshot, actions, drag, beginDrag, openMenu, openSnoozePicker, editing, setEditing, newFolder } = useSidebar()
  const rowRef = useRef<HTMLDivElement>(null)
  const [doing, setDoing] = useState(false)
  const renaming = editing?.kind === 'tab' && editing.id === tab.id
  useHold('rename', renaming)
  const active = tab.id === snapshot.activeTabId
  const display = snapshot.settings.sidebar.titleDisplay
  const target = drag?.target?.zone === 'tree' ? drag.target : null
  const edge = target?.anchorId === tab.id ? target.edge : null
  const label = displayTitle(tab)
  const inSplit = !!snapshot.split?.tabIds.includes(tab.id)
  const isParent = !parent && childCount > 0
  const folders = snapshot.folders.filter((f) => f.spaceId === tab.spaceId)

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

  const menu = (at: { x: number; y: number }): MenuItem[] => [
    { label: 'Lock', onSelect: () => actions.lockTab(tab.id) },
    { label: 'Rename', onSelect: startRename },
    ...(tab.customTitle ? [{ label: 'Reset to site title', onSelect: () => actions.renameTab(tab.id, null) }] : []),
    { label: 'Duplicate', onSelect: () => actions.duplicateTab(tab.id) },
    parent
      ? { label: 'Move out of subpage', onSelect: () => actions.outdentTab(tab.id) }
      : { label: 'Make subpage', disabled: !canIndent(view, tab.id), onSelect: () => actions.indentTab(tab.id) },
    ...(parent ? [] : [moveToFolderItem(folders, tab, actions, view), { label: 'New Folder with this tab', onSelect: () => newFolder([tab.id]) }]),
    moveToSpaceItem(snapshot, tab, actions),
    snoozeItem(tab, actions, openSnoozePicker, at),
    { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
    ...(inSplit
      ? [
          { label: 'Swap sides', onSelect: () => actions.swapSplit() },
          { label: 'Close split view', onSelect: () => actions.closeSplit() },
        ]
      : [{ label: 'Open in split view', onSelect: () => actions.openInSplit(tab.id) }]),
    { label: 'Done', onSelect: () => setDoing(true) },
    { label: 'Close without archiving', danger: true, onSelect: () => actions.closeTab(tab.id) },
  ]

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
      data-folder-id={folderId ?? ''}
      data-top-id={topId}
      data-top-index={topIndex}
      data-parent-id={parent?.id ?? ''}
      data-parent-index={parent?.index ?? ''}
      data-index={index}
      data-has-children={isParent}
      data-collapsed={collapsed}
      data-count={childCount}
      data-last-child={lastChildId ?? ''}
      className={[
        'sb-row',
        'title-' + display,
        active && 'active',
        parent && 'indent',
        folderId && 'in-folder',
        !tab.live && 'asleep',
        drag?.tabId === tab.id && 'dragging',
        doing && 'is-done',
        edge === 'before' && 'drop-before',
        edge === 'after' && 'drop-after',
        edge === 'into' && 'drop-into',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => {
        if (!renaming && !doing) void actions.activateTab(tab.id)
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
        if (!renaming) beginDrag(e, tab)
      }}
      onContextMenu={(e) => openMenu(e, menu({ x: e.clientX, y: e.clientY }))}
    >
      {active && <span className="sb-marker" aria-hidden />}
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
      <Favicon url={faviconFor(tab)} />
      {renaming ? (
        <RenameInput initial={label} label="Page name" onCommit={commitRename} onCancel={stopRename} />
      ) : (
        display !== 'favicon-only' && <span className="sb-title">{label}</span>
      )}
      {isParent && collapsed && display !== 'favicon-only' && <span className="sb-count">{childCount}</span>}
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

function FolderRow({ node, index }: { node: FolderNode; index: number }) {
  const { actions, drag, beginFolderDrag, openMenu, editing, setEditing } = useSidebar()
  const { folder } = node
  const open = !folder.collapsed
  const renaming = editing?.kind === 'folder' && editing.id === folder.id
  useHold('rename', renaming)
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
    { label: open ? 'Collapse' : 'Expand', onSelect: toggle },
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
      data-count={node.nodes.length}
      data-parent-id=""
      data-has-children={node.nodes.length > 0}
      className={['sb-row', 'sb-folder', drag?.tabId === folder.id && 'dragging', edge === 'before' && 'drop-before', edge === 'after' && 'drop-after', into && 'drop-into'].filter(Boolean).join(' ')}
      onClick={(e) => {
        if (renaming || (e.target as HTMLElement).closest('input,[data-act]')) return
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
        if (!renaming) beginFolderDrag(e, folder)
      }}
      onContextMenu={(e) => openMenu(e, menu())}
    >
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
      <span className="sb-favicon">
        <IconFolder />
      </span>
      {renaming ? (
        <RenameInput initial={folder.name} label="Folder name" onCommit={commit} onCancel={() => setEditing(null)} />
      ) : (
        <span className="sb-title" data-testid="folder-title">
          {folder.name || DEFAULT_FOLDER_NAME} <span className="sb-folder-count">({tabCountLabel(node.tabCount)})</span>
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

function Group({ node, view, index, folder, topId, topIndex }: { node: TreeNode; view: SpaceView; index: number; folder?: Folder; topId: string; topIndex: number }) {
  const { tab, children } = node
  const collapsed = !!tab.collapsed && children.length > 0
  const lastChildId = children[children.length - 1]?.id ?? null
  return (
    <div role="group">
      <TabRow tab={tab} view={view} index={index} folderId={folder?.id ?? null} topId={topId} topIndex={topIndex} childCount={children.length} lastChildId={lastChildId} collapsed={collapsed} />
      {!collapsed &&
        children.map((c, j) => (
          <TabRow key={c.id} tab={c} view={view} index={j} folderId={folder?.id ?? null} parent={{ id: tab.id, index }} topId={topId} topIndex={topIndex} lastChildId={lastChildId} />
        ))}
    </div>
  )
}

/** The Tabs section: folders and loose tabs (with subpages), then "+ New Tab". */
export function PageTree({ view }: { view: SpaceView }) {
  const { actions, drag } = useSidebar()
  const end = drag?.target?.zone === 'tree' && drag.target.edge === 'end'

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
      <div className="sb-section-head caps" data-testid="tabs-section">
        Tabs
      </div>
      <div role="tree" aria-orientation="vertical" aria-label="Tabs">
        {view.items.map((it, i) =>
          it.kind === 'tab' ? (
            <Group key={it.node.tab.id} node={it.node} view={view} index={i} topId={it.node.tab.id} topIndex={i} />
          ) : (
            <div key={it.node.folder.id} role="group" className="sb-folder-group">
              <FolderRow node={it.node} index={i} />
              {!it.node.folder.collapsed &&
                it.node.nodes.map((n, j) => <Group key={n.tab.id} node={n} view={view} index={j} folder={it.node.folder} topId={it.node.folder.id} topIndex={i} />)}
            </div>
          ),
        )}
      </div>
      <div className={'sb-tail' + (end ? ' drop-end' : '')}>
        <button className="sb-row sb-newtab" data-testid="new-tab-row" onClick={() => actions.newTab()}>
          <span className="sb-favicon">
            <IconPlus />
          </span>
          <span className="sb-title">New Tab</span>
        </button>
      </div>
    </div>
  )
}
