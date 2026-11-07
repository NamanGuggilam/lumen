import type { Session } from 'electron'
import type { UaDataPayload } from '../../shared/googleIdentity'
import { withPrivacySignals } from '../privacy/signals'
import { getRequestHooks } from '../privacy/requestHooks'
import { fromChromeResponseHeaders, restoreIdentityHeaders, toChromeHeaders, fromChromeRequestHeaders } from '../../shared/webRequestMerge'
import { AcceptChStore, withChromeHints } from './hintsPolicy'
import { rewriteRequestHeaders, type GoogleSignInMode } from './userAgent'

export interface UaPolicy {
  /** Clean Chrome UA (Electron/app tokens removed). */
  chromeUA: string
  /** settings.advanced.googleSignInCompat, read live so toggling applies immediately. */
  compat: () => boolean
  platform: string
  /** settings.advanced.googleSignInMode, read live. */
  mode: () => GoogleSignInMode
  /** Real Chrome client hints (this build's Chromium), shared by headers and the JS side. */
  hints: UaDataPayload
  /** settings.privacy.doNotTrack, read live (see refreshRequestHeaders). */
  doNotTrack: () => boolean
  /** Where Accept-CH opt-ins persist per partition (persistent partitions only; read lazily). */
  acceptChStorage?: { load: (partition: string) => unknown; save: (partition: string, map: Record<string, string[]>) => void }
}

/**
 * Session level (every partition: Spaces, Inbox, private Spaces, panels):
 * - default UA = clean Chrome
 * - header rewrite on Google's sign-in host (real Chrome hints or Firefox UA, per mode), applied to the very
 *   first request too — before any per-tab override can take effect.
 */
export function configureSessionUserAgent(s: Session, p: UaPolicy, partition?: string): void {
  s.setUserAgent(p.chromeUA)
  // Persist opt-ins like Chrome does, but never for private (non-persist:) partitions.
  const persist = partition?.startsWith('persist:') && p.acceptChStorage ? p.acceptChStorage : null
  const loaded = persist ? persist.load(partition!) : null
  const store = new AcceptChStore(
    loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? (loaded as Record<string, string[]>) : null,
    persist ? (all) => persist.save(partition!, all) : null,
  )
  acceptCh.set(s, store)
  // Accept-CH opt-ins come from top-level navigation responses. Nothing else in Lumen uses onHeadersReceived.
  s.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    // Accept-CH is read from what the server sent (Lumen's identity logic does not depend on extension edits).
    if (details.resourceType === 'mainFrame') store.recordResponse(details.url, details.responseHeaders)
    const ext = getRequestHooks(s)?.headersReceived(details)
    if (!ext) return callback({})
    void ext.then(
      (r) => {
        if (r.cancel) return callback({ cancel: true })
        if (r.redirectUrl) {
          const h = fromChromeResponseHeaders((r.responseHeaders ?? toChromeHeaders(details.responseHeaders)).filter((x) => x.name.toLowerCase() !== 'location'))
          h['Location'] = [r.redirectUrl]
          return callback({ responseHeaders: h, statusLine: 'HTTP/1.1 302 Found' })
        }
        callback(r.responseHeaders ? { responseHeaders: fromChromeResponseHeaders(r.responseHeaders) } : {})
      },
      () => callback({}),
    )
  })
  installRequestHeaders(s, p)
}

const acceptCh = new WeakMap<Session, AcceptChStore>()

/** Forget a session's Accept-CH opt-ins (Clear browsing data → cookies & site data, as in Chrome). */
export function clearAcceptCh(s: Session): void {
  acceptCh.get(s)?.clear()
}

/**
 * The one onBeforeSendHeaders listener per session (a new call replaces the old one), on every URL:
 *  1. canonical Chrome client hints on every http(s) request (low-entropy always, high-entropy where
 *     the site opted in with Accept-CH), matching the native navigator.userAgentData;
 *  2. Google sign-in compatibility on accounts.google.com (Firefox mode strips the hints again);
 *  3. Do Not Track / Global Privacy Control when that setting is on.
 */
export function installRequestHeaders(s: Session, p: UaPolicy): void {
  const store = acceptCh.get(s) ?? new AcceptChStore()
  s.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    // Extensions go first; whatever they do, the identity pass below runs LAST and wins (UA, client hints, ...).
    const ext = getRequestHooks(s)?.beforeSendHeaders(details)
    if (!ext) return callback(finish(details, details.requestHeaders))
    void ext.then(
      (r) => {
        if (r.cancel) return callback({ cancel: true })
        const edited = r.requestHeaders ? restoreIdentityHeaders(details.requestHeaders, fromChromeRequestHeaders(r.requestHeaders)) : details.requestHeaders
        callback(finish(details, edited))
      },
      () => callback(finish(details, details.requestHeaders)),
    )
  })
  function finish(details: Electron.OnBeforeSendHeadersListenerDetails, base: Record<string, string>): Electron.BeforeSendResponse {
    const top = details.resourceType === 'mainFrame' ? null : topLevelUrl(details)
    const requested = store.forRequest(details.url, top, details.resourceType === 'mainFrame')
    let headers = withChromeHints(base, details.url, p.hints, requested)
    if (onGoogleSignInHost(details.url))
      headers = rewriteRequestHeaders(headers, { url: details.url, compat: p.compat(), platform: p.platform, mode: p.mode(), hints: p.hints, chromeUA: p.chromeUA })
    return { requestHeaders: withPrivacySignals(headers, p.doNotTrack()) }
  }
}

/** URL of the top-level page a request belongs to (frame tree first, then the WebContents). */
function topLevelUrl(d: { frame?: Electron.WebFrameMain | null; webContents?: Electron.WebContents }): string | null {
  try {
    const top = d.frame?.top
    if (top && !top.isDestroyed?.()) return top.url
  } catch {
    /* frame gone */
  }
  try {
    return d.webContents && !d.webContents.isDestroyed() ? d.webContents.getURL() : null
  } catch {
    return null
  }
}

function onGoogleSignInHost(url: string): boolean {
  try {
    return new URL(url).hostname === 'accounts.google.com'
  } catch {
    return false
  }
}

/*
 * There is deliberately NO per-webContents UA switching (the old attachGoogleSignInCompat, removed
 * 2026-11-06). Calling webContents.setUserAgent() while a navigation is in flight (did-start-navigation /
 * will-redirect) cancels it with ERR_ABORTED, so every signed-out Google page that redirects through
 * accounts.google.com (Gmail, Classroom, Docs, search results that open them) bounced back to where it
 * came from. Headers are rewritten per request above (first request and redirects included), and the
 * page's JS identity comes from the identity script (src/shared/googleIdentity.ts), so nothing is lost.
 */
