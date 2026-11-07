import type { CSSProperties } from 'react'
import type { TabView } from '../../../../shared/model'
import { IconLock, IconReturn, IconUnlock, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar } from './context'
import { useHold } from './menu'
import { displayTitle, faviconFor, isAwayFromHome, pinnedColumns } from './model'
import { Favicon, RenameInput, moveToSpaceItem } from './parts'

function Tile({ tab }: { tab: TabView }) {
  const { snapshot, actions, drag, beginDrag, openMenu, editing, setEditing } = useSidebar()
  const renaming = editing?.kind === 'tab' && editing.id === tab.id
  const setRenaming = (on: boolean) => setEditing(on ? { kind: 'tab', id: tab.id } : null)
  useHold('rename', renaming)
  const target = drag?.target?.zone === 'locked' ? drag.target : null
  const away = isAwayFromHome(tab)
  const edge = target?.anchorId === tab.id ? target.edge : null
  const label = displayTitle(tab)

  const commit = (value: string) => {
    setRenaming(false)
    const next = value.trim()
    if (next === label) return
    void actions.renameTab(tab.id, next === '' || next === tab.title ? null : next)
  }

  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={tab.id === snapshot.activeTabId}
      title={label}
      data-dnd-tile={tab.id}
      className={[
        'sb-tile',
        tab.id === snapshot.activeTabId && 'active',
        drag?.tabId === tab.id && 'dragging',
        !tab.live && 'asleep',
        edge === 'before' && 'drop-before',
        edge === 'after' && 'drop-after',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => {
        if (!renaming) void actions.activateTab(tab.id)
      }}
      onKeyDown={(e) => {
        if (renaming || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void actions.activateTab(tab.id)
        }
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button,input')) setRenaming(true)
      }}
      onPointerDown={(e) => {
        if (!renaming) beginDrag(e, tab)
      }}
      onContextMenu={(e) =>
        openMenu(e, [
          { label: 'Unlock', onSelect: () => actions.unlockTab(tab.id) },
          { label: 'Rename', onSelect: () => setRenaming(true) },
          ...(tab.customTitle ? [{ label: 'Reset to site title', onSelect: () => actions.renameTab(tab.id, null) }] : []),
          { label: 'Duplicate', onSelect: () => actions.duplicateTab(tab.id) },
          { label: 'Back to locked URL', disabled: !away, onSelect: () => actions.returnHome(tab.id) },
          moveToSpaceItem(snapshot, tab, actions),
          ...(snapshot.split?.tabIds.includes(tab.id)
            ? [
                { label: 'Swap sides', onSelect: () => actions.swapSplit() },
                { label: 'Close split view', onSelect: () => actions.closeSplit() },
              ]
            : [{ label: 'Open in split view', onSelect: () => actions.openInSplit(tab.id) }]),
          { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
        ])
      }
    >
      <Favicon url={faviconFor(tab)} />
      <span className="sb-tile-lock" aria-label="Locked" data-testid="lock-icon" title="Locked">
        <IconLock />
      </span>
      <button
        className="sb-tile-unlock"
        tabIndex={-1}
        title="Unlock"
        aria-label="Unlock"
        onClick={(e) => {
          e.stopPropagation()
          void actions.unlockTab(tab.id)
        }}
      >
        <IconUnlock />
      </button>
      {away && <span className="sb-away-dot" aria-label="Away from locked URL" />}
      {(tab.audible || tab.muted) && (
        <button
          className="sb-tile-badge"
          tabIndex={-1}
          title={tab.muted ? 'Unmute' : 'Mute'}
          onClick={(e) => {
            e.stopPropagation()
            void actions.toggleMute(tab.id)
          }}
        >
          {tab.muted ? <IconVolumeOff /> : <IconVolume />}
        </button>
      )}
      {away && (
        <button
          className="sb-tile-home"
          tabIndex={-1}
          title="Back to locked URL"
          onClick={(e) => {
            e.stopPropagation()
            void actions.returnHome(tab.id)
          }}
        >
          <IconReturn />
        </button>
      )}
      {renaming && (
        <div className="sb-tile-rename">
          <RenameInput initial={label} label="Page name" onCommit={commit} onCancel={() => setRenaming(false)} />
        </div>
      )}
    </div>
  )
}

export function LockedGrid({ tabs }: { tabs: TabView[] }) {
  const { snapshot, drag } = useSidebar()
  const target = drag?.target?.zone === 'locked' ? drag.target : null
  if (tabs.length === 0 && !drag) return null
  const cols = pinnedColumns(snapshot.sidebar.width)

  return (
    <section className="sb-pinned-section" aria-label="Pinned" data-testid="pinned-section">
    <div className="sb-section-head caps">Pinned</div>
    <div
      className={'sb-pinned no-drag' + (target?.edge === 'end' ? ' drop-end' : '') + (tabs.length === 0 ? ' empty' : '')}
      style={{ '--cols': cols } as CSSProperties}
      data-dnd-grid
      role="tablist"
      aria-label="Locked tabs"
    >
      {tabs.length === 0 && <span className="sb-pinned-hint">Drop to lock</span>}
      {tabs.map((tab) => (
        <Tile key={tab.id} tab={tab} />
      ))}
    </div>
    </section>
  )
}
