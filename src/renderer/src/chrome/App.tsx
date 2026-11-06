import { useCallback, useRef } from 'react'
import { displayUrl } from '../../../shared/url'
import { IconBack, IconClose, IconForward, IconGlobe, IconMax, IconMin, IconReload, IconStop } from '../icons'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'

const api = window.browserAPI

export function App() {
  useTheme()
  const state = useUi((s) => s.state)
  if (!state) return null
  const { sidebar, tab } = state
  const side = state.settings.sidebar.side

  return (
    <div className={`shell side-${side}`}>
      {!sidebar.collapsed && <Sidebar width={sidebar.width} />}
      <main className="content-slot">
        {tab?.crashed && (
          <div className="crash">
            <div className="crash-title">This tab crashed</div>
            <div className="crash-sub">{displayUrl(tab.url)}</div>
            <button className="pill" onClick={() => api.invoke('tab:reload', {})}>
              Reload
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

function Sidebar({ width }: { width: number }) {
  const state = useUi((s) => s.state)!
  const { tab, platform } = state
  const isMac = platform === 'darwin'

  return (
    <aside className="sidebar glass-surface" style={{ width }}>
      <div className="sidebar-tint" />
      <header className="sidebar-top">
        {isMac ? <div className="traffic-space" /> : <WindowControls />}
        <div className="nav no-drag">
          <button className="icon-btn" title="Back" disabled={!tab?.canGoBack} onClick={() => api.invoke('tab:back', {})}>
            <IconBack />
          </button>
          <button
            className="icon-btn"
            title="Forward"
            disabled={!tab?.canGoForward}
            onClick={() => api.invoke('tab:forward', {})}
          >
            <IconForward />
          </button>
          {tab?.loading ? (
            <button className="icon-btn" title="Stop" onClick={() => api.invoke('tab:stop', {})}>
              <IconStop />
            </button>
          ) : (
            <button className="icon-btn" title="Reload" onClick={() => api.invoke('tab:reload', {})}>
              <IconReload />
            </button>
          )}
        </div>
      </header>

      <div className="sidebar-scroll">
        {tab && (
          <div className="tab-row active" title={tab.url} onDoubleClick={() => api.invoke('command:run', { id: 'urlBar.open' })}>
            <span className="favicon">{tab.favicon ? <img src={tab.favicon} alt="" /> : <IconGlobe />}</span>
            <span className="tab-title">{tab.title || displayUrl(tab.url) || 'New Tab'}</span>
            <span
              className={`progress ${tab.loading ? 'loading' : 'done'}`}
              style={{ transform: `scaleX(${tab.loading ? tab.progress : 1})` }}
            />
          </div>
        )}
      </div>
      <ResizeHandle />
    </aside>
  )
}

function WindowControls() {
  return (
    <div className="win-controls no-drag">
      <button className="icon-btn" title="Minimize" onClick={() => api.invoke('window:control', { action: 'minimize' })}>
        <IconMin />
      </button>
      <button className="icon-btn" title="Maximize" onClick={() => api.invoke('window:control', { action: 'maximize' })}>
        <IconMax />
      </button>
      <button className="icon-btn close" title="Close" onClick={() => api.invoke('window:control', { action: 'close' })}>
        <IconClose />
      </button>
    </div>
  )
}

function ResizeHandle() {
  const side = useUi((s) => s.state!.settings.sidebar.side)
  const frame = useRef(0)
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = e.currentTarget
      el.setPointerCapture(e.pointerId)
      const move = (ev: PointerEvent) => {
        const width = side === 'left' ? ev.clientX : window.innerWidth - ev.clientX
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => api.invoke('layout:setSidebar', { width }))
      }
      const up = () => {
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', up)
      }
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', up)
    },
    [side],
  )
  return <div className="resize-handle no-drag" onPointerDown={onPointerDown} />
}
