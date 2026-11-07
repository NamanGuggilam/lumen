import type { ExtensionInfo } from '../../../shared/extensions'
import type { Rect } from '../../../shared/ipc'
import { ExtBadge, ExtensionIcon } from './parts'
import './extensions.css'

/** Up to three pinned extension icons under the sidebar header. Renders nothing when none are pinned. */
export function PinnedExtensions({ items, onActivate }: { items: ExtensionInfo[]; onActivate: (ext: ExtensionInfo, anchor: Rect) => void }) {
  if (items.length === 0) return null
  return (
    <div className="ext-pins no-drag" role="toolbar" aria-label="Pinned extensions">
      {items.map((ext) => (
        <button
          key={ext.id}
          type="button"
          className="ext-pin"
          title={ext.action?.title || ext.name}
          aria-label={ext.name}
          data-testid="ext-pinned"
          data-ext-id={ext.id}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            onActivate(ext, { x: r.x, y: r.y, width: r.width, height: r.height })
          }}
        >
          <ExtensionIcon name={ext.name} icon={ext.icon} />
          <ExtBadge ext={ext} />
        </button>
      ))}
    </div>
  )
}
