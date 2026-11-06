import { useState } from 'react'
import type { TabView } from '../../../../shared/model'
import { IconChevron, IconDone, IconLock, IconSplit, IconPlus, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar, type MenuItem } from './context'
import { useHold } from './menu'
import { canIndent, displayTitle, faviconFor, type SpaceView } from './model'
import { Favicon, RenameInput, moveToSpaceItem, snoozeItem } from './parts'

interface RowProps {
  tab: TabView
  view: SpaceView
  /** Index among siblings (top level, or inside the parent). */
  index: number
  parent?: { id: string; index: number }
  childCount?: number
  lastChildId?: string | null
  collapsed?: boolean
}

function TabRow({ tab, view, index, parent, childCount = 0, lastChildId = null, collapsed = false }: RowProps) {
  const { snapshot, actions, drag, beginDrag, openMenu, openSnoozePicker } = useSidebar()
  const [renaming, setRenaming] = useState(false)
  useHold('rename', renaming)
  const active = tab.id === snapshot.activeTabId
  const display = snapshot.settings.sidebar.titleDisplay
  const target = drag?.target?.zone === 'tree' ? drag.target : null
  const edge = target?.anchorId === tab.id ? target.edge : null
  const label = displayTitle(tab)
  const inSplit = !!snapshot.split?.tabIds.includes(tab.id)
  const isParent = !parent && childCount > 0

  const startRename = () => setRenaming(true)
  const commitRename = (value: string) => {
    setRenaming(false)
    const next = value.trim()
    if (next === label) return
    // Empty (or back to the page's own title) clears the custom title.
    void actions.renameTab(tab.id, next === '' || next === tab.title ? null : next)
  }

  const menu = (at: { x: number; y: number }): MenuItem[] => [
    { label: 'Lock', onSelect: () => actions.lockTab(tab.id) },
    { label: 'Rename', onSelect: startRename },
    parent
      ? { label: 'Move out of subpage', onSelect: () => actions.outdentTab(tab.id) }
      : { label: 'Make subpage', disabled: !canIndent(view, tab.id), onSelect: () => actions.indentTab(tab.id) },
    moveToSpaceItem(snapshot, tab, actions),
    snoozeItem(tab, actions, openSnoozePicker, at),
    { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
    ...(inSplit
      ? [
          { label: 'Swap sides', onSelect: () => actions.swapSplit() },
          { label: 'Close split view', onSelect: () => actions.closeSplit() },
        ]
      : [{ label: 'Open in split view', onSelect: () => actions.openInSplit(tab.id) }]),
    { label: 'Done', onSelect: () => actions.doneTab(tab.id) },
    { label: 'Close without archiving', danger: true, onSelect: () => actions.closeTab(tab.id) },
  ]

  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={active}
      aria-expanded={isParent ? !collapsed : undefined}
      title={display === 'favicon-only' || display === 'truncate' ? label + '\n' + tab.url : tab.url}
      data-dnd-row={tab.id}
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
        !tab.live && 'asleep',
        drag?.tabId === tab.id && 'dragging',
        edge === 'before' && 'drop-before',
        edge === 'after' && 'drop-after',
        edge === 'into' && 'drop-into',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => {
        if (!renaming) void actions.activateTab(tab.id)
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button,input')) startRename()
      }}
      onKeyDown={(e) => {
        if (renaming) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.activateTab(tab.id)
        } else if (e.key === 'F2') {
          e.preventDefault()
          startRename()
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
      {display !== 'favicon-only' &&
        (renaming ? (
          <RenameInput initial={label} label="Page name" onCommit={commitRename} onCancel={() => setRenaming(false)} />
        ) : (
          <span className="sb-title">{label}</span>
        ))}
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
          tabIndex={-1}
          title="Lock"
          onClick={(e) => {
            e.stopPropagation()
            void actions.lockTab(tab.id)
          }}
        >
          <IconLock />
        </button>
        <button
          className="sb-act sb-act-hover"
          tabIndex={-1}
          title="Done — move to Archive"
          onClick={(e) => {
            e.stopPropagation()
            void actions.doneTab(tab.id)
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

export function PageTree({ view }: { view: SpaceView }) {
  const { actions, drag } = useSidebar()
  const end = drag?.target?.zone === 'tree' && drag.target.edge === 'end'

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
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
    <div className="sb-scroll no-drag" data-dnd-list data-top-count={view.tree.length} onKeyDown={onKeyDown}>
      <div role="tablist" aria-orientation="vertical" aria-label="Pages">
        {view.tree.map(({ tab, children }, i) => {
          const collapsed = !!tab.collapsed && children.length > 0
          const lastChildId = children[children.length - 1]?.id ?? null
          return (
            <div key={tab.id} role="group">
              <TabRow
                tab={tab}
                view={view}
                index={i}
                childCount={children.length}
                lastChildId={lastChildId}
                collapsed={collapsed}
              />
              {!collapsed &&
                children.map((c, j) => (
                  <TabRow
                    key={c.id}
                    tab={c}
                    view={view}
                    index={j}
                    parent={{ id: tab.id, index: i }}
                    lastChildId={lastChildId}
                  />
                ))}
            </div>
          )
        })}
      </div>
      <div className={'sb-tail' + (end ? ' drop-end' : '')}>
        <button className="sb-row sb-newtab" onClick={() => actions.newTab()}>
          <span className="sb-favicon">
            <IconPlus />
          </span>
          <span className="sb-title">New page</span>
        </button>
      </div>
    </div>
  )
}
