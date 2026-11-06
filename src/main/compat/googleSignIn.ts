import type { Session, WebContents } from 'electron'
import { rewriteRequestHeaders, userAgentFor } from './userAgent'

export interface UaPolicy {
  /** Clean Chrome UA (Electron/app tokens removed). */
  chromeUA: string
  /** settings.advanced.googleSignInCompat, read live so toggling applies immediately. */
  compat: () => boolean
  platform: string
}

/**
 * Session level (every partition: Spaces, Inbox, private Spaces, panels):
 * - default UA = clean Chrome
 * - header rewrite on Google's sign-in host (Firefox UA, no Sec-CH-UA*), applied to the very
 *   first request too — before any per-tab override can take effect.
 */
export function configureSessionUserAgent(s: Session, p: UaPolicy): void {
  s.setUserAgent(p.chromeUA)
  s.webRequest.onBeforeSendHeaders({ urls: ['*://accounts.google.com/*'] }, (details, callback) => {
    callback({
      requestHeaders: rewriteRequestHeaders(details.requestHeaders, {
        url: details.url,
        compat: p.compat(),
        platform: p.platform,
      }),
    })
  })
}

/**
 * webContents level: switch navigator.userAgent to Firefox while the main frame is on
 * accounts.google.com (so the page's JS sees the same UA as the request header), and back to
 * Chrome as soon as it navigates anywhere else (including redirects back to the site).
 */
export function attachGoogleSignInCompat(wc: WebContents, p: UaPolicy): void {
  const apply = (url: string) => {
    if (wc.isDestroyed()) return
    const want = userAgentFor(url, { compat: p.compat(), platform: p.platform, chromeUA: p.chromeUA })
    if (wc.getUserAgent() !== want) wc.setUserAgent(want)
  }
  wc.on('did-start-navigation', (details) => {
    if (details.isMainFrame) apply(details.url)
  })
  wc.on('will-redirect', (details) => {
    if (details.isMainFrame) apply(details.url)
  })
}
