import { app, type Session, type WebContents } from 'electron'
import { CertAllowList, eligibleHost } from './certAllow'

/**
 * Certificate errors: reject by default. The only way through is the user's explicit "Proceed anyway"
 * on the warning page, which allows exactly (partition, host, certificate fingerprint) until quit.
 */
const list = new CertAllowList()
const scopes = new WeakMap<Session, string>()
let scopeCount = 0
const eligible = new WeakSet<WebContents>()
const pending = new Map<number, { url: string; fingerprint: string }>()

function scopeOf(s: Session): string {
  let id = scopes.get(s)
  if (!id) scopes.set(s, (id = `s${++scopeCount}`))
  return id
}

/** Only normal web tabs may ever get an exception (not lumen:// pages, chrome/overlay/panel views or Peek). */
export function markCertEligible(wc: WebContents): void {
  eligible.add(wc)
}

/** True when "Proceed anyway" can be offered for this tab's last certificate failure. */
export function canProceed(wc: WebContents, url: string): boolean {
  const p = pending.get(wc.id)
  return eligible.has(wc) && !!p && eligibleHost(url) !== null && eligibleHost(p.url) === eligibleHost(url)
}

/** Allow the pending certificate for this tab's exact host in its partition. */
export function proceedAnyway(wc: WebContents): boolean {
  try {
    const p = pending.get(wc.id)
    if (!p || !eligible.has(wc)) return false
    return list.allow(scopeOf(wc.session), p.url, p.fingerprint)
  } catch {
    return false
  }
}

export function installCertificateHandler(): void {
  app.on('certificate-error', (event, wc, url, _error, certificate, callback, isMainFrame) => {
    try {
      event.preventDefault()
      const ok = eligible.has(wc) && list.isAllowed(scopeOf(wc.session), url, certificate.fingerprint)
      if (!ok && isMainFrame) pending.set(wc.id, { url, fingerprint: certificate.fingerprint })
      callback(ok)
    } catch (err) {
      console.error('[cert] handler failed, rejecting', err)
      try {
        callback(false)
      } catch {
        /* already answered */
      }
    }
  })
}
