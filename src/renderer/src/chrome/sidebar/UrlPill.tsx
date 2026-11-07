import './favorites.css'
import { urlPillInfo } from '../../../../shared/favorites'
import { IconLock, IconWarning } from '../../icons'
import { useSidebar } from './context'

/**
 * Slim rounded pill between the top bar and the Favorites: the current page's domain with a lock (https) or a
 * warning (not secure). Clicking it opens the ⌘L address bar for the current tab. Off via Settings → Sidebars.
 */
export function UrlPillView({ info, onClick }: { info: { domain: string; secure: boolean } | null; onClick?: () => void }) {
  return (
    <div className="sb-pill-wrap no-drag">
      <button
        type="button"
        className={'sb-pill' + (info ? '' : ' empty')}
        data-testid="url-pill"
        data-secure={info ? String(info.secure) : undefined}
        aria-label={info ? `${info.domain}, ${info.secure ? 'secure connection' : 'not secure'}. Edit address` : 'Search or enter address'}
        title={info && !info.secure ? 'Not secure. Edit address' : 'Edit address'}
        onClick={onClick}
      >
        {info && <span className="sb-pill-icon">{info.secure ? <IconLock /> : <IconWarning />}</span>}
        <span className="sb-pill-text">{info ? info.domain : 'Search or enter address'}</span>
      </button>
    </div>
  )
}

export function UrlPill() {
  const { snapshot, actions } = useSidebar()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  if (!snapshot.settings.sidebar.showUrlPill || !tab) return null
  return <UrlPillView info={urlPillInfo(tab.url)} onClick={() => void actions.openUrlBar()} />
}
