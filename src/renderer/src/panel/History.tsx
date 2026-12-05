import { useEffect, useState } from 'react'
import { PANEL_STRIP_HEIGHT, dayLabel, type PanelHistoryItem } from '../../../shared/panels'
import { IconSearch, IconSite } from './icons'

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const QUERY_DEBOUNCE_MS = 150

/** The built-in History tool: recent pages by day, with a search box. Click opens the page in a new tab. */
export function HistoryList({ items, query, now = Date.now(), onQuery, onOpen }: { items: PanelHistoryItem[]; query: string; now?: number; onQuery(q: string): void; onOpen(url: string): void }) {
  const [text, setText] = useState(query)
  useEffect(() => {
    if (text === query) return
    const t = setTimeout(() => onQuery(text), QUERY_DEBOUNCE_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])
  let last = ''
  return (
    <div className="rl" data-testid="panel-history" style={{ top: PANEL_STRIP_HEIGHT }}>
      <label className="hs-search">
        <IconSearch />
        <input className="hs-input" placeholder="Search history" aria-label="Search history" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
      </label>
      {items.length === 0 ? (
        <p className="rl-empty">{query.trim() ? 'Nothing in your history matches.' : 'Pages you visit are listed here. Private Spaces are never recorded.'}</p>
      ) : (
        <ul className="rl-list">
          {items.map((it) => {
            const label = query.trim() ? '' : dayLabel(it.lastVisitAt, now)
            const head = label && label !== last
            last = label || last
            return (
              <li key={it.url} className="hs-item">
                {head && <p className="caps rl-head">{label}</p>}
                <div className="rl-row" data-testid="history-item" title={it.url}>
                  <button className="rl-open" onClick={() => onOpen(it.url)}>
                    <span className="rl-icon">
                      <IconSite />
                    </span>
                    <span className="rl-text">
                      <span className="rl-title">{it.title || host(it.url)}</span>
                      <span className="rl-host">{host(it.url)}</span>
                    </span>
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
