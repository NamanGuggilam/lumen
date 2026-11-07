import { useEffect } from 'react'
import type { ExtensionPermissionPrompt } from '../../../shared/extensions'
import type { OverlayShowPayload, Rect } from '../../../shared/ipc'
import { ExtensionsPopover } from './ExtensionsPopover'
import { PermissionCard } from './PermissionCard'
import './extensions.css'

const api = window.browserAPI

/** Kind 'extensions': transparent click-away layer with the popover under the header icon. */
export function ExtensionsLayer({ anchor, onClose }: { anchor: Rect | null; onClose: () => void }) {
  return (
    <div className="overlay-root" onMouseDown={onClose}>
      <ExtensionsPopover anchor={anchor} onClose={onClose} />
    </div>
  )
}

/** Kind 'extensionPopup': the native popup view sits above this frame; clicking anywhere else closes it. */
export function PopupLayer({ frame, onClose }: { frame: Rect | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="overlay-root" onMouseDown={onClose}>
      {frame && <div className="extpopup-frame" data-testid="ext-popup-frame" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }} />}
    </div>
  )
}

/** Kind 'extensionPermission': scrim over the page area and the card at its top. Esc or click-away cancels. */
export function PermissionLayer({ open, prompt, onCancel }: { open: OverlayShowPayload; prompt: ExtensionPermissionPrompt | null; onCancel: () => void }) {
  const r = open.contentRect
  return (
    <div className="overlay-root" onMouseDown={onCancel}>
      <div className="page-backdrop" style={{ left: r.x, top: r.y, width: r.width, height: r.height }}>
        <div className="scrim" />
      </div>
      {prompt && (
        <div className="extperm-card-pos" style={{ left: r.x, top: r.y, width: r.width }} onMouseDown={(e) => e.stopPropagation()}>
          <PermissionCard
            key={prompt.requestId}
            autoFocus
            name={prompt.extension.name}
            icon={prompt.extension.icon}
            permissions={prompt.permissions}
            kind={prompt.kind}
            onConfirm={() => void api.invoke('extensions:respondPermission', { requestId: prompt.requestId, allow: true })}
            onCancel={() => void api.invoke('extensions:respondPermission', { requestId: prompt.requestId, allow: false })}
          />
        </div>
      )}
    </div>
  )
}
