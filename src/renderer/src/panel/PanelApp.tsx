import { useEffect, useRef, useState } from 'react'
import { clampPanelWidth, type PanelBridge, type PanelUiState } from '../../../shared/panels'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { NowPlayingPill } from './Pill'
import { PanelStrip } from './Strip'
import { ReadLaterList } from './ReadLater'
import { HistoryList } from './History'
import { NotesPanel } from './Notes'
import { CLAUDE_PANEL_ID } from '../../../shared/notes'
import { IconBack, IconForward, IconHome, IconMore, IconReload, IconSendPage } from './icons'

const bridge = () => window.browserAPI as unknown as PanelBridge

export function PanelApp() {
  useTheme()
  const [state, setState] = useState<PanelUiState | null>(null)
  const width = useUi((s) => s.state?.settings.rightPanel.width)
  const showNowPlaying = useUi((s) => s.state?.settings.nowPlaying.pill ?? true)
  const pending = useRef<number | null>(null)

  useEffect(() => {
    const api = bridge()
    const off = api.on('panel:state', setState)
    void api.invoke('panel:state').then(setState)
    return off
  }, [])

  if (!state) return null
  const api = bridge()

  if (state.mode === 'pill') {
    return state.nowPlaying ? (
      <NowPlayingPill
        np={state.nowPlaying}
        onToggle={() => void api.invoke('panel:pill', { action: 'toggle' })}
        onNext={() => void api.invoke('panel:pill', { action: 'next' })}
        onPrev={() => void api.invoke('panel:pill', { action: 'previous' })}
        onReveal={() => void api.invoke('panel:pill', { action: 'reveal' })}
      />
    ) : null
  }

  // Throttle resize reports to one per animation frame.
  const resize = (w: number) => {
    if (pending.current !== null) cancelAnimationFrame(pending.current)
    pending.current = requestAnimationFrame(() => {
      pending.current = null
      void api.invoke('panel:resize', { width: clampPanelWidth(w) }) // main applies the window-relative cap
    })
  }

  const active = state.panels.find((d) => d.id === state.activeId)
  return (
    <PanelStrip
      panels={state.panels}
      activeId={state.activeId}
      form={state.form}
      canAddMusic={state.canAddMusic}
      currentWidth={width}
      onSelect={(id) => void api.invoke('panel:select', { id })}
      onContextMenu={(id) => void api.invoke('panel:contextMenu', { id })}
      onRemove={(id) => void api.invoke('panel:remove', { id })}
      onOpenAdd={() => void api.invoke('panel:openForm', { kind: 'add' })}
      onCloseForm={() => void api.invoke('panel:closeForm')}
      onAdd={(url, title) => void api.invoke('panel:add', title.trim() ? { url, title } : { url })}
      onAddMusic={() => void api.invoke('panel:addMusic')}
      onRename={(id, title) => void api.invoke('panel:rename', { id, title })}
      onResize={resize}
      size={state.activeSize}
      onSetSize={(size) => void api.invoke('panel:setSize', { size })}
      open={state.open}
      side={state.side}
      badges={state.badges}
      onClose={() => void api.invoke('panel:close')}
      nowPlaying={showNowPlaying ? state.nowPlaying : null}
      onMedia={(action) => void api.invoke('panel:pill', { action })}
      actions={
        <>
          {active && active.kind !== 'notes' && active.kind !== 'readLater' && active.kind !== 'history' && (
            <>
              <button className="icon-btn" title="Back" aria-label="Back" data-testid="panel-back" onClick={() => void api.invoke('panel:nav', { action: 'back' })}>
                <IconBack />
              </button>
              <button className="icon-btn" title="Forward" aria-label="Forward" data-testid="panel-forward" onClick={() => void api.invoke('panel:nav', { action: 'forward' })}>
                <IconForward />
              </button>
              <button className="icon-btn" title={`Back to ${active.title}'s start page`} aria-label="Home" data-testid="panel-home" onClick={() => void api.invoke('panel:nav', { action: 'home' })}>
                <IconHome />
              </button>
            </>
          )}
          {active && active.kind !== 'notes' && active.kind !== 'readLater' && active.kind !== 'history' && (
            <button
              className="icon-btn"
              title={`Reload ${active.title}  ${api.platform === 'darwin' ? '⌘R' : 'Ctrl+R'}`}
              aria-label={`Reload ${active.title}`}
              data-testid="panel-reload"
              onClick={() => void api.invoke('panel:reload', { id: active.id })}
            >
              <IconReload />
            </button>
          )}
          {active && active.kind !== 'notes' && active.kind !== 'readLater' && active.kind !== 'history' && (
            <button
              className="icon-btn"
              title={`More for ${active.title}`}
              aria-label={`More for ${active.title}`}
              data-testid="panel-more"
              onClick={() => void api.invoke('panel:contextMenu', { id: active.id })}
            >
              <IconMore />
            </button>
          )}
          {state.activeId === CLAUDE_PANEL_ID && (
            <button
              className="icon-btn"
              title={`Ask about this page  ${api.platform === 'darwin' ? '⇧⌘K' : 'Ctrl+Shift+K'}`}
              aria-label="Ask Claude about this page"
              data-testid="claude-send-page"
              onClick={() => void api.invoke('panel:claudeSendPage')}
            >
              <IconSendPage />
            </button>
          )}
        </>
      }
      body={
        state.panels.find((d) => d.id === state.activeId)?.kind === 'notes' && state.notes ? (
          <NotesPanel
            state={state.notes}
            onSave={(key, text) => void api.invoke('panel:noteSave', { key, text })}
            onOpen={(key) => void api.invoke('panel:noteOpen', { key })}
            onDelete={(key) => void api.invoke('panel:noteDelete', { key })}
            onView={(view) => void api.invoke('panel:notesView', { view })}
            onNewNote={() => void api.invoke('panel:myNoteNew')}
            onOpenNote={(id) => void api.invoke('panel:myNoteOpen', { id })}
            onSaveNote={(id, text) => void api.invoke('panel:myNoteSave', { id, text })}
            onDeleteNote={(id) => void api.invoke('panel:myNoteDelete', { id })}
            onQuery={(query) => void api.invoke('panel:myNotesQuery', { query })}
          />
        ) : state.panels.find((d) => d.id === state.activeId)?.kind === 'history' ? (
          <HistoryList
            items={state.history ?? []}
            query={state.historyQuery ?? ''}
            onQuery={(query) => void api.invoke('panel:historyQuery', { query })}
            onOpen={(url) => void api.invoke('panel:historyOpen', { url })}
          />
        ) : state.panels.find((d) => d.id === state.activeId)?.kind === 'readLater' ? (
          <ReadLaterList
            items={state.readLater}
            hint={api.platform === 'darwin' ? '⇧⌘D' : 'Ctrl+Shift+D'}
            onOpen={(id) => void api.invoke('panel:readLaterOpen', { id })}
            onRemove={(id) => void api.invoke('panel:readLaterRemove', { id })}
          />
        ) : null
      }
    />
  )
}
