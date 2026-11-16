import './favorites.css'
import { urlPillInfo } from '../../../../shared/favorites'
import { isTranslatedUrl, languageName, originalUrl } from '../../../../shared/translate'
import { IconEllipsis, IconLock, IconTranslate, IconWarning } from '../../icons'
import { useSidebar } from './context'

type Anchor = { x: number; y: number; width: number; height: number }
const rectOf = (el: Element): Anchor => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
}

/**
 * Slim rounded pill between the top bar and the Favorites: the current page's domain with a lock (https) or a
 * warning (not secure). Clicking it opens the ⌘L address bar for the current tab. Off via Settings → Sidebars.
 * At its end: Translate (when the page is in a language you don't use, or is translated: back to the original)
 * and ⋯, the page tools card (translate, zoom, extensions, print, share…).
 */
export function UrlPillView({
  info,
  onClick,
  translate,
  onTranslate,
  onTools,
}: {
  info: { domain: string; secure: boolean } | null
  onClick?: () => void
  /** 'offer' = page in another language (name shown in the tooltip), 'translated' = showing a translation. */
  translate?: { state: 'offer' | 'translated'; from?: string } | null
  onTranslate?: () => void
  onTools?: (anchor: Anchor) => void
}) {
  const tools = !!onTools
  return (
    <div className="sb-pill-wrap no-drag">
      <button
        type="button"
        className={'sb-pill' + (info ? '' : ' empty') + (tools ? ' has-tools' : '')}
        data-testid="url-pill"
        data-secure={info ? String(info.secure) : undefined}
        aria-label={info ? `${info.domain}, ${info.secure ? 'secure connection' : 'not secure'}. Edit address` : 'Search or enter address'}
        title={info && !info.secure ? 'Not secure. Edit address' : 'Edit address'}
        onClick={onClick}
      >
        {info && <span className="sb-pill-icon">{info.secure ? <IconLock /> : <IconWarning />}</span>}
        <span className="sb-pill-text">{info ? info.domain : 'Search or enter address'}</span>
      </button>
      {tools && (
        <span className="sb-pill-tools">
          {translate && (
            <button
              type="button"
              className={`sb-pill-tool${translate.state === 'translated' ? ' is-on' : ''}`}
              data-testid="url-pill-translate"
              aria-pressed={translate.state === 'translated'}
              title={translate.state === 'translated' ? 'Show original' : `Translate from ${translate.from ? languageName(translate.from) : 'its language'}`}
              aria-label={translate.state === 'translated' ? 'Show original' : 'Translate page'}
              onClick={onTranslate}
            >
              <IconTranslate />
            </button>
          )}
          <button type="button" className="sb-pill-tool" data-testid="url-pill-tools" title="Page tools" aria-label="Page tools" onClick={(e) => onTools?.(rectOf(e.currentTarget))}>
            <IconEllipsis />
          </button>
        </span>
      )}
    </div>
  )
}

export function UrlPill() {
  const { snapshot, actions } = useSidebar()
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId)
  if (!snapshot.settings.sidebar.showUrlPill || !tab) return null
  const translated = isTranslatedUrl(tab.url)
  return (
    <UrlPillView
      info={urlPillInfo(translated ? originalUrl(tab.url) : tab.url)}
      onClick={() => void actions.openUrlBar()}
      translate={translated ? { state: 'translated' } : tab.translateFrom ? { state: 'offer', from: tab.translateFrom } : null}
      onTranslate={() => void actions.runCommand?.('page.translate')}
      onTools={(anchor) => void actions.openPageTools?.(anchor)}
    />
  )
}
