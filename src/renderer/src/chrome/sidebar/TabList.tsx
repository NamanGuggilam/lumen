import { useEffect, useRef, useState } from 'react'
import type { Folder, TabView } from '../../../../shared/model'
import { IconChevron, IconClose, IconDone, IconFolder, IconFolderPlus, IconPlus, IconReturn, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar } from './context'
import { CLICK_DELAY_MS, isAwayFromHome, tabLabel, type SpaceView, faviconFor } from './model'
import { Favicon } from './parts'

function TabRow({ tab, index, folderId }: { tab: TabView; index: number; folderId: string | null }) {
  const { snapshot, actions, drag, beginDrag, openMenu } = useSidebar()
  const active = tab.id === snapshot.activeTabId
  const display = snapshot.settings.sidebar.titleDisplay
  const target = drag?.target?.zone === 'list' ? drag.target : null
  const edge = target?.anchorId === tab.id ? target.edge : null
  const pinnedAway = isAwayFromHome(tab)
  const label = tabLabel(tab)

  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={active}
      title={display === 'favicon-only' || display === 'truncate' ? `${label}\n${tab.url}` : tab.url}
      data-dnd-row={tab.id}
      data-row-kind="tab"
      data-folder-id={folderId ?? ''}
      data-index={index}
      className={[
        'sb-row',
        `title-${display}`,
        active && 'active',
        folderId && 'indent',
        !tab.live && 'asleep',
        drag?.tabId === tab.id && 'dragging',
        edge === 'before' && 'drop-before',
        edge === 'after' && 'drop-after',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => actions.activateTab(tab.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          actions.activateTab(tab.id)
        }
      }}
      onPointerDown={(e) => beginDrag(e, tab)}
      onContextMenu={(e) =>
        openMenu(e, [
          { label: 'Pin tab', onSelect: () => actions.pinTab(tab.id) },
          { label: 'New folder with tab', onSelect: () => actions.createFolder(tab.spaceId, [tab.id]) },
          { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
          { label: 'Close tab', danger: true, onSelect: () => actions.closeTab(tab.id) },
        ])
      }
    >
      {active && <span className="sb-marker" aria-hidden />}
      <Favicon url={faviconFor(tab)} />
      {display !== 'favicon-only' && <span className="sb-title">{label}</span>}
      <span className="sb-actions">
        {(tab.audible || tab.muted) && (
          <button
            className="sb-act sb-act-sound"
            tabIndex={-1}
            title={tab.muted ? 'Unmute tab' : 'Mute tab'}
            onClick={(e) => {
              e.stopPropagation()
              actions.toggleMute(tab.id)
            }}
          >
            {tab.muted ? <IconVolumeOff /> : <IconVolume />}
          </button>
        )}
        {pinnedAway && (
          <button
            className="sb-act sb-act-hover"
            tabIndex={-1}
            title="Back to pinned URL"
            onClick={(e) => {
              e.stopPropagation()
              actions.returnHome(tab.id)
            }}
          >
            <IconReturn />
          </button>
        )}
        <button
          className="sb-act sb-act-hover"
          tabIndex={-1}
          title="Done — move to Archive"
          onClick={(e) => {
            e.stopPropagation()
            actions.archiveTab(tab.id)
          }}
        >
          <IconDone />
        </button>
        <button
          className="sb-act sb-act-hover"
          tabIndex={-1}
          title="Close tab"
          onClick={(e) => {
            e.stopPropagation()
            actions.closeTab(tab.id)
          }}
        >
          <IconClose />
        </button>
      </span>
      {active && (
        <span
          className={`sb-progress ${tab.loading ? 'loading' : 'done'}`}
          style={{ transform: `scaleX(${tab.loading ? tab.progress : 1})` }}
        />
      )}
    </div>
  )
}

function FolderRow({ folder, count }: { folder: Folder; count: number }) {
  const { actions, drag, openMenu } = useSidebar()
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState(folder.name)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const into = drag?.target?.zone === 'list' && drag.target.anchorId === folder.id

  const commit = () => {
    setRenaming(false)
    const name = draft.trim()
    if (name && name !== folder.name) void actions.renameFolder(folder.id, name)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={!folder.collapsed}
      data-dnd-row={folder.id}
      data-row-kind="folder"
      data-collapsed={folder.collapsed}
      data-count={count}
      className={`sb-row sb-folder${into ? ' drop-into' : ''}`}
      onClick={() => {
        if (renaming) return
        clearTimeout(timer.current)
        timer.current = setTimeout(() => void actions.toggleFolder(folder.id), CLICK_DELAY_MS)
      }}
      onDoubleClick={() => {
        clearTimeout(timer.current)
        setDraft(folder.name)
        setRenaming(true)
      }}
      onKeyDown={(e) => {
        if (renaming) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.toggleFolder(folder.id)
        } else if (e.key === 'F2') {
          setDraft(folder.name)
          setRenaming(true)
        }
      }}
      onContextMenu={(e) =>
        openMenu(e, [
          {
            label: 'Rename folder',
            onSelect: () => {
              setDraft(folder.name)
              setRenaming(true)
            },
          },
          { label: 'Delete folder', danger: true, onSelect: () => actions.deleteFolder(folder.id) },
        ])
      }
    >
      <span className={`sb-chevron${folder.collapsed ? '' : ' open'}`}>
        <IconChevron />
      </span>
      <span className="sb-folder-icon">
        <IconFolder />
      </span>
      {renaming ? (
        <input
          className="sb-input"
          autoFocus
          value={draft}
          aria-label="Folder name"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') setRenaming(false)
          }}
        />
      ) : (
        <span className="sb-title">{folder.name}</span>
      )}
      <span className="sb-actions">
        <button
          className="sb-act sb-act-hover"
          tabIndex={-1}
          title="Delete folder"
          onClick={(e) => {
            e.stopPropagation()
            void actions.deleteFolder(folder.id)
          }}
        >
          <IconClose />
        </button>
      </span>
    </div>
  )
}

export function TabList({ view, spaceId }: { view: SpaceView; spaceId: string }) {
  const { actions, drag } = useSidebar()
  const end = drag?.target?.zone === 'list' && drag.target.edge === 'end'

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
    <div className="sb-scroll no-drag" data-dnd-list data-loose-count={view.loose.length} onKeyDown={onKeyDown}>
      <div role="tablist" aria-orientation="vertical" aria-label="Tabs">
        {view.folders.map(({ folder, tabs }) => (
          <div key={folder.id} role="group" aria-label={folder.name}>
            <FolderRow folder={folder} count={tabs.length} />
            {!folder.collapsed && tabs.map((t, i) => <TabRow key={t.id} tab={t} index={i} folderId={folder.id} />)}
          </div>
        ))}
        {view.loose.map((t, i) => (
          <TabRow key={t.id} tab={t} index={i} folderId={null} />
        ))}
      </div>
      <div className={`sb-tail${end ? ' drop-end' : ''}`}>
        <button className="sb-row sb-newtab" onClick={() => actions.newTab()}>
          <span className="sb-favicon">
            <IconPlus />
          </span>
          <span className="sb-title">New Tab</span>
        </button>
        <button className="icon-btn sb-newfolder" title="New folder" onClick={() => actions.createFolder(spaceId)}>
          <IconFolderPlus />
        </button>
      </div>
    </div>
  )
}
