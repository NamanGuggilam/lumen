import { useEffect, useRef, useState } from 'react'
import { clampPanelWidth, type PanelBridge, type PanelUiState } from '../../../shared/panels'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { NowPlayingPill } from './Pill'
import { PanelStrip } from './Strip'
import { ReadLaterList } from './ReadLater'

const bridge = () => window.browserAPI as unknown as PanelBridge

export function PanelApp() {
  useTheme()
  const [state, setState] = useState<PanelUiState | null>(null)
  const width = useUi((s) => s.state?.settings.rightPanel.width)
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

  return (
    <PanelStrip
      panels={state.panels}
      activeId={state.activeId}
      form={state.form}
      canAddMusic={state.canAddMusic}
      currentWidth={width}
      onSelect={(id) => void api.invoke('panel:select', { id })}
      onContextMenu={(id) => void api.invoke('panel:contextMenu', { id })}
      onOpenAdd={() => void api.invoke('panel:openForm', { kind: 'add' })}
      onCloseForm={() => void api.invoke('panel:closeForm')}
      onAdd={(url, title) => void api.invoke('panel:add', title.trim() ? { url, title } : { url })}
      onAddMusic={() => void api.invoke('panel:addMusic')}
      onRename={(id, title) => void api.invoke('panel:rename', { id, title })}
      onResize={resize}
      size={state.activeSize}
      onSetSize={(size) => void api.invoke('panel:setSize', { size })}
      body={
        state.panels.find((d) => d.id === state.activeId)?.kind === 'readLater' ? (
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
