/**
 * Built-in passwords card (overlay, never takes typing focus from the page):
 * - fill: the site's saved accounts under the sign-in field; click one to fill. "Manage passwords" opens Settings.
 * - save: "Save password for <site>?" with Save / Never / Not now.
 * Passwords never reach this renderer: it only sees sites and usernames.
 */
import { useEffect } from 'react'
import type { AutofillCard as Card } from '../../../shared/passwords'
import { IconClose, IconKey, IconSettings } from '../icons'

const api = window.browserAPI

export function AutofillCardView({ card }: { card: Card }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void api.invoke(card.mode === 'save' ? 'autofill:answer' : 'autofill:close', card.mode === 'save' ? { decision: 'dismiss' } : undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [card.mode])

  if (card.mode === 'fill')
    return (
      <div className="af-layer">
        <div className="af-card" role="listbox" aria-label={`Saved logins for ${card.site}`} data-testid="autofill-card">
          <div className="af-list">
            {card.accounts.map((a) => (
              <button key={a.id} type="button" role="option" aria-selected={false} className="af-row" onClick={() => void api.invoke('autofill:pick', { id: a.id })}>
                <span className="af-icon">
                  <IconKey />
                </span>
                <span className="af-text">
                  <span className="af-user">{a.username || '(no username)'}</span>
                  <span className="af-site">{card.site}</span>
                </span>
              </button>
            ))}
          </div>
          <button type="button" className="af-foot" onClick={() => void api.invoke('autofill:manage')}>
            <IconSettings />
            <span>Manage passwords</span>
          </button>
        </div>
      </div>
    )

  return (
    <div className="af-layer">
      <div className="af-card af-save" role="dialog" aria-label={card.update ? 'Update password' : 'Save password'} data-testid="autofill-save">
        <div className="af-save-head">
          <span className="af-icon">
            <IconKey />
          </span>
          <span className="af-save-title">{card.update ? 'Update password' : 'Save password'} for {card.site}?</span>
          <button type="button" className="icon-btn" aria-label="Not now" onClick={() => void api.invoke('autofill:answer', { decision: 'dismiss' })}>
            <IconClose />
          </button>
        </div>
        <div className="af-save-user">{card.username || '(no username)'}</div>
        <div className="af-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void api.invoke('autofill:answer', { decision: 'never' })}>
            Never for this site
          </button>
          <span className="st-grow" />
          <button type="button" className="btn btn-primary" data-testid="autofill-save-btn" onClick={() => void api.invoke('autofill:answer', { decision: 'save' })}>
            {card.update ? 'Update' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
