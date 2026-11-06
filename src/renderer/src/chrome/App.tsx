import { displayUrl } from '../../../shared/url'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { useSidebarActions } from '../sidebarActions'
import { Sidebar } from './sidebar'

const api = window.browserAPI

export function App() {
  useTheme()
  const state = useUi((s) => s.state)
  const actions = useSidebarActions()
  if (!state) return null
  const side = state.settings.sidebar.side
  const active = state.tabs.find((t) => t.id === state.activeTabId) ?? null
  const space = state.spaces.find((s) => s.id === state.activeSpaceId)

  return (
    <div className={`shell side-${side}`} style={{ ['--space-tint' as string]: space?.color }}>
      <Sidebar snapshot={state} actions={actions} />
      <main className="content-slot">
        {active?.crashed && (
          <div className="slot-message">
            <div className="slot-title">This tab crashed</div>
            <div className="slot-sub">{displayUrl(active.url)}</div>
            <button className="pill" onClick={() => api.invoke('tab:reload', {})}>
              Reload
            </button>
          </div>
        )}
        {!active && (
          <div className="slot-message">
            <div className="slot-title">{space?.icon} {space?.name ?? 'Lumen'}</div>
            <div className="slot-sub">No open tabs in this Space</div>
            <button className="pill" onClick={() => actions.newTab()}>
              New Tab
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
