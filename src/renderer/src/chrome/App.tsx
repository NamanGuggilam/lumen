import { displayUrl } from '../../../shared/url'
import { useSidebarActions } from '../sidebarActions'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { Greeting } from './Greeting'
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
  const collapsed = state.sidebar.collapsed

  return (
    <div className={`shell side-${side} ${collapsed ? 'collapsed' : ''}`} style={{ ['--space-tint' as string]: space?.color }}>
      <div className="window-glass" aria-hidden />
      <Sidebar snapshot={state} actions={actions} />
      <main className="content-slot">
        {/* The page's native view sits exactly inside this card (see contentRect in main). */}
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
      </main>
    </div>
  )
}
