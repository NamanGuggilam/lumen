import type { ExtensionInfo } from '../../../shared/extensions'

/** Extension icon (data: URL) or a calm letter tile when there is none. */
export function ExtensionIcon({ name, icon }: { name: string; icon: string | null }) {
  if (icon) return <img className="ext-icon" src={icon} alt="" draggable={false} />
  return (
    <span className="ext-icon ext-icon-fallback" aria-hidden>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/** Short badge text shows as text; longer text collapses to a dot. */
export function ExtBadge({ ext }: { ext: Pick<ExtensionInfo, 'action'> }) {
  const text = ext.action?.badgeText ?? ''
  if (!text) return null
  return text.length <= 3 ? (
    <span className="ext-badge ext-badge-text tnum" data-testid="ext-badge">
      {text}
    </span>
  ) : (
    <span className="ext-badge ext-badge-dot" data-testid="ext-badge" title={text} />
  )
}
