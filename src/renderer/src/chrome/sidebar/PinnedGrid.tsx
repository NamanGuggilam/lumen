import type { CSSProperties } from 'react'
import type { TabView } from '../../../../shared/model'
import { IconReturn, IconVolume, IconVolumeOff } from '../../icons'
import { useSidebar } from './context'
import { isAwayFromHome, pinnedColumns, tabLabel, faviconFor } from './model'
import { Favicon } from './parts'

export function PinnedGrid({ tabs }: { tabs: TabView[] }) {
  const { snapshot, actions, drag, beginDrag, openMenu } = useSidebar()
  const target = drag?.target?.zone === 'pinned' ? drag.target : null
  if (tabs.length === 0 && !drag) return null
  const cols = pinnedColumns(snapshot.sidebar.width)

  return (
    <div
      className={`sb-pinned no-drag${target?.edge === 'end' ? ' drop-end' : ''}${tabs.length === 0 ? ' empty' : ''}`}
      style={{ '--cols': cols } as CSSProperties}
      data-dnd-grid
      role="tablist"
      aria-label="Pinned tabs"
    >
      {tabs.length === 0 && <span className="sb-pinned-hint">Drop to pin</span>}
      {tabs.map((tab) => {
        const away = isAwayFromHome(tab)
        const edge = target?.anchorId === tab.id ? target.edge : null
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={tab.id === snapshot.activeTabId}
            title={tabLabel(tab)}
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
                { label: 'Unpin tab', onSelect: () => actions.unpinTab(tab.id) },
                { label: 'Back to pinned URL', disabled: !away, onSelect: () => actions.returnHome(tab.id) },
                { label: tab.muted ? 'Unmute' : 'Mute', disabled: !tab.audible && !tab.muted, onSelect: () => actions.toggleMute(tab.id) },
                { label: 'Close tab', danger: true, onSelect: () => actions.closeTab(tab.id) },
              ])
            }
          >
            <Favicon url={faviconFor(tab)} />
            {away && <span className="sb-away-dot" aria-label="Away from pinned URL" />}
            {(tab.audible || tab.muted) && (
              <button
                className="sb-tile-badge"
                tabIndex={-1}
                title={tab.muted ? 'Unmute' : 'Mute'}
                onClick={(e) => {
                  e.stopPropagation()
                  actions.toggleMute(tab.id)
                }}
              >
                {tab.muted ? <IconVolumeOff /> : <IconVolume />}
              </button>
            )}
            {away && (
              <button
                className="sb-tile-home"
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
          </div>
        )
      })}
    </div>
  )
}
