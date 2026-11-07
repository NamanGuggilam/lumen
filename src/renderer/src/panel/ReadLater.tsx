import { useState } from 'react'
import type { ReadLaterItem } from '../../../shared/readLater'
import { PANEL_STRIP_HEIGHT } from '../../../shared/panels'
import { IconClose, IconReadLater } from './icons'

function Fav({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false)
  return url && !failed ? <img className="rl-fav" src={url} alt="" onError={() => setFailed(true)} /> : <IconReadLater />
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The built-in Read Later panel: saved pages, oldest first (new ones at the bottom). Click opens; x removes. */
export function ReadLaterList({ items, hint, onOpen, onRemove }: { items: ReadLaterItem[]; hint: string; onOpen(id: string): void; onRemove(id: string): void }) {
  return (
    <div className="rl" data-testid="read-later" style={{ top: PANEL_STRIP_HEIGHT }}>
      <p className="caps rl-head">Read Later</p>
      {items.length === 0 ? (
        <p className="rl-empty">
          Nothing saved yet. Press {hint} on a page, or right-click a tab and choose Save to Read Later.
        </p>
      ) : (
        <ul className="rl-list">
          {items.map((it) => (
            <li key={it.id} className="rl-row" data-testid="read-later-item" title={it.url}>
              <button className="rl-open" onClick={() => onOpen(it.id)}>
                <span className="rl-icon">
                  <Fav url={it.faviconUrl} />
                </span>
                <span className="rl-text">
                  <span className="rl-title">{it.title}</span>
                  <span className="rl-host">{host(it.url)}</span>
                </span>
              </button>
              <button className="icon-btn rl-remove" aria-label={`Remove ${it.title}`} title="Remove" onClick={() => onRemove(it.id)}>
                <IconClose />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
