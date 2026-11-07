/**
 * One identity for every web page: Google Chrome on this OS, applied through the DevTools protocol's
 * Emulation.setUserAgentOverride with full userAgentMetadata. Chromium itself then produces the UA
 * string, every Sec-CH-UA* header (low-entropy always, high-entropy when a site asks via Accept-CH /
 * Critical-CH) and the native navigator.userAgentData (incl. getHighEntropyValues), so they cannot
 * disagree. Electron's session.setUserAgent / app.userAgentFallback alone drop all UA metadata.
 *
 * Applied once, in app 'web-contents-created', before the WebContents can start any navigation,
 * and never changed afterwards (changing a UA mid-load cancels the load; see HANDOFF).
 * Only Emulation is used: no Runtime/Page/Network domains are enabled, and nothing sets
 * navigator.webdriver (that comes only from --enable-automation / Emulation.setAutomationOverride).
 */
import type { WebContents } from 'electron'
import type { UaDataPayload } from '../../shared/googleIdentity'

/** CDP Emulation.UserAgentMetadata built from the same hints the rest of the app uses (pure). */
export function cdpUserAgentMetadata(h: UaDataPayload): Record<string, unknown> {
  return {
    brands: h.brands.map((b) => ({ brand: b.brand, version: b.version })),
    fullVersionList: h.fullVersionList.map((b) => ({ brand: b.brand, version: b.version })),
    fullVersion: h.uaFullVersion,
    platform: h.platform,
    platformVersion: h.platformVersion,
    architecture: h.architecture,
    model: h.model,
    mobile: h.mobile,
    bitness: h.bitness,
    wow64: h.wow64,
  }
}

/** navigator.platform Chrome reports per OS. */
export const NAV_PLATFORM: Record<string, string> = { darwin: 'MacIntel', win32: 'Win32', linux: 'Linux x86_64' }

export interface ChromeIdentity {
  /** Reduced Chrome UA ("… Chrome/156.0.0.0 …"). */
  userAgent: string
  hints: UaDataPayload
  /** process.platform */
  platform: string
  /** Comma list (acceptLanguageList): becomes navigator.languages and the Accept-Language header. */
  acceptLanguage?: string
}

const applied = new WeakSet<WebContents>()

/** True when this WebContents carries the native Chrome identity (so no JS-side imitation is needed). */
export function hasChromeIdentity(wc: WebContents): boolean {
  return applied.has(wc)
}

/**
 * Attach the debugger (protocol 1.3) and set the override. Call synchronously from
 * 'web-contents-created'. Returns false (and leaves the WebContents untouched) if attaching fails,
 * e.g. DevTools already owns it; the session-level UA still applies then.
 */
export function applyChromeIdentity(wc: WebContents, id: ChromeIdentity, log: (msg: string) => void = () => {}): boolean {
  if (applied.has(wc) || wc.isDestroyed()) return applied.has(wc)
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  } catch (e) {
    log(`[ua] debugger attach failed: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
  applied.add(wc)
  void wc.debugger
    .sendCommand('Emulation.setUserAgentOverride', {
      userAgent: id.userAgent,
      platform: NAV_PLATFORM[id.platform] ?? 'Linux x86_64',
      userAgentMetadata: cdpUserAgentMetadata(id.hints),
      ...(id.acceptLanguage ? { acceptLanguage: id.acceptLanguage } : {}),
    })
    .catch((e: unknown) => log(`[ua] setUserAgentOverride failed: ${e instanceof Error ? e.message : String(e)}`))
  return true
}
