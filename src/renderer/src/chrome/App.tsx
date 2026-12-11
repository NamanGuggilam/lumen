import { zenHost } from '../../../shared/zen'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { EdgeView } from '../../../shared/model'
import { displayUrl } from '../../../shared/url'
import { EdgeHint } from '../edge/EdgeHint'
import { useSidebarActions } from '../sidebarActions'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { ErrorCard } from './ErrorCard'
import { Greeting } from './Greeting'
import { Sidebar } from './sidebar'
import { useExtensions } from '../extensions/store'
import { SplitFrames } from './split/SplitFrames'
import { NavSwipeArrow, useNavSwipe } from './navswipe/NavSwipeArrow'
import { TabStrip } from './tabstrip/TabStrip'

const api = window.browserAPI

type DockPhase = 'out' | 'entering' | 'in' | 'leaving'

/**
 * Docked (pinned) sidebar lifecycle: mount closed → next frame open (glide in); on undock keep it
 * mounted while it slides out, unmount on transitionend. Re-docking mid-exit reverses from where it is.
 * Coming from the floating peek (already on screen) it appears in place with no slide.
 */
function useDockPhase(docked: boolean, edge: EdgeView): [DockPhase, () => void] {
  const [phase, setPhase] = useState<DockPhase>(docked ? 'in' : 'out')
  const wasFloating = useRef(edge.floating && edge.visible)
  useEffect(() => {
    const fromPeek = wasFloating.current
    wasFloating.current = edge.floating && edge.visible
    if (docked) {
      if (fromPeek) return setPhase('in')
      setPhase((p) => (p === 'in' ? 'in' : p === 'leaving' ? 'in' : 'entering'))
    } else {
      setPhase((p) => (p === 'out' ? 'out' : 'leaving'))
    }
  }, [docked, edge.floating, edge.visible])
  useEffect(() => {
    if (phase !== 'entering') return
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('in')))
    return () => cancelAnimationFrame(raf)
  }, [phase])
  return [phase, () => setPhase((p) => (p === 'leaving' ? 'out' : p))]
}

export function App() {
  useTheme()
  const state = useUi((s) => s.state)
  const actions = useSidebarActions()
  const extensions = useExtensions((s) => s.list)
  const side = state?.settings.sidebar.side ?? 'left'
  const panelSide = side === 'left' ? 'right' : 'left'
  const tabsEdge = state?.edges[side] ?? { mode: 'auto', width: 248, visible: false, floating: false }
  const tabsDocked = tabsEdge.visible && !tabsEdge.floating
  const [dock, onDockEnd] = useDockPhase(tabsDocked, tabsEdge)
  const navSwipe = useNavSwipe()

  // Page-card inset follows main's native glide: open = decelerate, close = accelerate.
  const [cardMotion, setCardMotion] = useState<'open' | 'close' | null>(null)
  const panelEdge = state?.edges[panelSide]
  const panelDocked = !!panelEdge && panelEdge.visible && !panelEdge.floating
  const lastDock = useRef({ tabs: tabsDocked, panel: panelDocked })
  useEffect(() => {
    const prev = lastDock.current
    if (prev.tabs === tabsDocked && prev.panel === panelDocked) return
    setCardMotion((tabsDocked && !prev.tabs) || (panelDocked && !prev.panel) ? 'open' : 'close')
    lastDock.current = { tabs: tabsDocked, panel: panelDocked }
  }, [tabsDocked, panelDocked])

  if (!state || !panelEdge) return null
  const active = state.tabs.find((t) => t.id === state.activeTabId) ?? null
  const space = state.spaces.find((s) => s.id === state.activeSpaceId)
  const split = state.splitPanes && state.splitPanes.length > 1 ? state.splitPanes : null
  const hints = state.settings.edges.showHints && !state.focusMode
  // Same strip as main's contentRect: the tab side's rail is part of its docked width, and a kept rail keeps its strip.
  const reserve = (s: 'left' | 'right') => {
    const e = state.edges[s]
    const rail = s === side ? (state.rail?.width ?? 0) : 0
    if (e.visible && !e.floating) return `${Math.round(e.width) + rail}px`
    if (s === side && state.rail?.keptVisible) return `${rail}px`
    return 'var(--page-inset)'
  }

  return (
    <div
      className={['shell', `side-${side}`, cardMotion ? `card-${cardMotion}` : ''].join(' ')}
      style={{ ['--space-tint' as string]: space?.color, ['--reserve-left' as string]: reserve('left'), ['--reserve-right' as string]: reserve('right') } as CSSProperties}
    >
      <div className="window-glass" aria-hidden />
      {(['top', 'bottom', 'left', 'right'] as const).map((at) => (
        <div key={at} className="drag-strip" data-at={at} aria-hidden />
      ))}
      {!tabsDocked && state.rail?.keptVisible && (
        <div className={`rail-strip rail-strip-${side}`}>
          <Sidebar snapshot={{ ...state, sidebar: { ...state.sidebar, collapsed: false } }} actions={actions} extensions={extensions} railOnly />
        </div>
      )}
      {dock !== 'out' && (
        <div
          className={['dock', `dock-${side}`, dock === 'in' ? 'is-open' : '', dock !== 'in' ? 'is-moving' : ''].join(' ')}
          style={{ width: tabsEdge.width + (state.rail?.width ?? 0) }}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && (e.propertyName === 'transform' || e.propertyName === 'opacity')) onDockEnd()
          }}
        >
          <Sidebar snapshot={{ ...state, sidebar: { ...state.sidebar, collapsed: false } }} actions={actions} extensions={extensions} />
        </div>
      )}
      <main className="content-slot has-tabstrip" onTransitionEnd={(e) => e.target === e.currentTarget && setCardMotion(null)}>
        {/* The tab bar is always there: it takes TAB_STRIP_PX above the card (main's contentRect leaves the same room). */}
        <TabStrip snapshot={state} actions={actions} />
        {/* The page's native view sits exactly inside this card (see contentRect in main). */}
        {!split && (
          <div className={`page-card${active && /^lumen:/i.test(active.url) ? ' internal' : ''}`}>
            {active?.zenBlocked && !active.crashed && <ZenCard url={active.zenBlocked} task={state.zenTask ?? null} />}
            {active?.loadError && !active.crashed && !active.zenBlocked && (
              <ErrorCard
                error={active.loadError}
                actions={{
                  retry: () => api.invoke('tab:reload', {}),
                  back: () => api.invoke('tab:errorBack', {}),
                  proceed: () => api.invoke('tab:certProceed', {}),
                }}
              />
            )}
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
      {split && (
        <div className="split-layer">
          {/* A resting pane shows the card too (its page view is hidden while it rests). */}
          {split.map((p) => {
            const t = state.tabs.find((x) => x.id === p.id)
            return t?.zenBlocked && !t.crashed ? (
              <div key={p.id} className="page-card zen-pane" data-testid="zen-pane" style={{ position: 'absolute', left: p.rect.x, top: p.rect.y, width: p.rect.width, height: p.rect.height }}>
                <ZenCard url={t.zenBlocked} task={state.zenTask ?? null} />
              </div>
            ) : null
          })}
          <SplitFrames
            panes={split}
            border={state.settings.appearance.pageInset > 0 ? 1 : 0}
            focusedId={state.activeTabId}
            labels={Object.fromEntries(split.map((p) => [p.id, state.tabs.find((t) => t.id === p.id)?.title ?? 'Tab']))}
            onResize={(gutter, delta, axis) => api.invoke('split:resize', { gutter, delta, axis })}
            onSwap={(a, b) => api.invoke('split:swap', { a, b })}
            onClose={(tabId) => api.invoke('split:close', { tabId })}
          />
        </div>
      )}
      <NavSwipeArrow swipe={navSwipe} />
      <EdgeHint side="left" hidden={!state.edges.left.visible} enabled={hints} />
      <EdgeHint side="right" hidden={!state.edges.right.visible} enabled={hints} />
    </div>
  )
}

/** Zen: the calm card a resting site shows instead of its page. In task Zen it names the task. */
function ZenCard({ url, task }: { url: string; task: string | null }) {
  return (
    <div className="card-message error-card zen-card" data-testid="zen-card">
      <div className="card-title serif">{task ? `Zen: ${task}` : 'This site is resting while Zen is on'}</div>
      <div className="card-sub error-host">{zenHost(url) || displayUrl(url)}</div>
      <p className="error-body">{task ? 'This site is not part of it.' : 'It will be here when Zen is off.'}</p>
      <div className="error-actions">
        <button className="btn btn-primary" data-testid="zen-back" onClick={() => api.invoke('tab:errorBack', {})}>
          Go back
        </button>
        <button className="btn btn-secondary" data-testid="zen-off" onClick={() => api.invoke('command:run', { id: 'zen.toggle' })}>
          Turn Zen off
        </button>
      </div>
    </div>
  )
}
