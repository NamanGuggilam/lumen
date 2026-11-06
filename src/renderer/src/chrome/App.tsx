import { displayUrl } from '../../../shared/url'
import { EdgeHint } from '../edge/EdgeHint'
import { useSidebarActions } from '../sidebarActions'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { Greeting } from './Greeting'
import { Sidebar } from './sidebar'
import { SplitFrames } from './split/SplitFrames'

const api = window.browserAPI

export function App() {
  useTheme()
  const state = useUi((s) => s.state)
  const actions = useSidebarActions()
  if (!state) return null
  const side = state.settings.sidebar.side
  const panelSide = side === 'left' ? 'right' : 'left'
  const active = state.tabs.find((t) => t.id === state.activeTabId) ?? null
  const space = state.spaces.find((s) => s.id === state.activeSpaceId)
  const tabsEdge = state.edges[side]
  const panelEdge = state.edges[panelSide]
  const tabsDocked = tabsEdge.visible && !tabsEdge.floating
  const panelDocked = panelEdge.visible && !panelEdge.floating
  const split = state.splitPanes && state.splitPanes.length > 1 ? state.splitPanes : null
  const hints = state.settings.edges.showHints && !state.focusMode

  return (
    <div
      className={['shell', `side-${side}`, tabsDocked ? 'tabs-docked' : 'tabs-hidden', panelDocked ? 'panel-docked' : 'panel-hidden']
        .join(' ')}
      style={{ ['--space-tint' as string]: space?.color }}
    >
      <div className="window-glass" aria-hidden />
      <Sidebar snapshot={state} actions={actions} />
      <main className="content-slot">
        {/* The page's native view sits exactly inside this card (see contentRect in main). */}
        {!split && (
          <div className="page-card">
            {active?.crashed && (
              <div className="card-message">
                <div className="card-title serif">This tab stopped working</div>
                <div className="card-sub">{displayUrl(active.url)}</div>
                <button className="btn btn-primary" onClick={() => api.invoke('tab:reload', {})}>
                  Reload
                </button>
              </div>
            )}
            {!active && <Greeting name={state.settings.profile.name} />}
          </div>
        )}
      </main>
      {/* Room for the docked right panel (its own native views sit on top). */}
      {panelDocked && <div className="panel-slot" style={{ width: panelEdge.width }} aria-hidden />}
      {split && (
        <div className="split-layer">
          <SplitFrames
            panes={split}
            border={state.settings.appearance.pageInset > 0 ? 1 : 0}
            focusedId={state.activeTabId}
            labels={Object.fromEntries(split.map((p) => [p.id, state.tabs.find((t) => t.id === p.id)?.title ?? 'Tab']))}
            onResize={(gutter, delta) => api.invoke('split:resize', { gutter, delta })}
            onSwap={(a, b) => api.invoke('split:swap', { a, b })}
            onClose={(tabId) => api.invoke('split:close', { tabId })}
          />
        </div>
      )}
      <EdgeHint side="left" hidden={!state.edges.left.visible} enabled={hints} />
      <EdgeHint side="right" hidden={!state.edges.right.visible} enabled={hints} />
    </div>
  )
}
