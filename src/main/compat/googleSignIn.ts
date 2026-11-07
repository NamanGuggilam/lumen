import type { Session } from 'electron'
import type { UaDataPayload } from '../../shared/googleIdentity'
import { withPrivacySignals } from '../privacy/signals'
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
}

/**
 * Session level (every partition: Spaces, Inbox, private Spaces, panels):
 * - default UA = clean Chrome
 * - header rewrite on Google's sign-in host (real Chrome hints or Firefox UA, per mode), applied to the very
 *   first request too — before any per-tab override can take effect.
 */
export function configureSessionUserAgent(s: Session, p: UaPolicy): void {
  s.setUserAgent(p.chromeUA)
  installRequestHeaders(s, p)
}

/**
 * The one onBeforeSendHeaders listener per session (a new call replaces the old one).
 * Normally it only watches Google's sign-in host; with Do Not Track on it watches every URL
 * so it can add DNT / Sec-GPC. Call again when privacy.doNotTrack changes.
 */
export function installRequestHeaders(s: Session, p: UaPolicy): void {
  const dnt = p.doNotTrack()
  s.webRequest.onBeforeSendHeaders({ urls: dnt ? ['<all_urls>'] : ['*://accounts.google.com/*'] }, (details, callback) => {
    // Same set the narrow filter used to match, so Google handling is unchanged with DNT on.
    const headers = onGoogleSignInHost(details.url)
      ? rewriteRequestHeaders(details.requestHeaders, {
          url: details.url,
          compat: p.compat(),
          platform: p.platform,
          mode: p.mode(),
          hints: p.hints,
          chromeUA: p.chromeUA,
        })
      : details.requestHeaders
    callback({ requestHeaders: withPrivacySignals(headers, p.doNotTrack()) })
  })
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
