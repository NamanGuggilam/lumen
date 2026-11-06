/**
 * User-agent policy (pure, unit-tested).
 *
 * 1. Everywhere: present as plain Chrome for our Chromium version — strip the "Electron/x.y"
 *    and "<AppName>/x.y" tokens Electron adds.
 * 2. Google sign-in compatibility: Google refuses sign-in from browsers it classifies as
 *    embedded ("This browser or app may not be secure"). On accounts.google.com only, we
 *    present as current stable Firefox and drop UA client hints. Everywhere else stays Chrome.
 */

/** Current stable Firefox (product-details.mozilla.org, 2026-11-06: 159.0.1). Major only, as Firefox reports. */
export const FIREFOX_VERSION = '159.0'

/** Remove Electron/app tokens: "… Chrome/156.0 Electron/45.2.1 Safari/537.36" → "… Chrome/156.0 Safari/537.36". */
export function cleanUserAgent(ua: string, appNames: string[] = ['Lumen']): string {
  let out = ua.replace(/\s+Electron\/\S+/gi, '')
  for (const name of appNames) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\s+${esc}\\/\\S+`, 'gi'), '')
  }
  return out.replace(/\s{2,}/g, ' ').trim()
}

/** A real Firefox UA string for the given platform. */
export function firefoxUserAgent(platform: string, version = FIREFOX_VERSION): string {
  const os =
    platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10.15'
      : platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${os}; rv:${version}) Gecko/20100101 Firefox/${version}`
}

/** Google's sign-in host (all its sign-in paths live under it). Nothing else qualifies. */
export function isGoogleSignInUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname === 'accounts.google.com'
  } catch {
    return false
  }
}

/**
 * Header rewrite for one request. Returns new headers (input untouched).
 * - Google sign-in (compat on): Firefox UA, no Sec-CH-UA* client hints (Firefox sends none).
 * - Everything else: User-Agent cleaned of Electron/app tokens, and any client hint mentioning Electron dropped.
 */
export function rewriteRequestHeaders(
  headers: Record<string, string>,
  opts: { url: string; compat: boolean; platform: string; appNames?: string[] },
): Record<string, string> {
  const out: Record<string, string> = {}
  const google = opts.compat && isGoogleSignInUrl(opts.url)
  for (const [k, v] of Object.entries(headers)) {
    const key = k.toLowerCase()
    if (key.startsWith('sec-ch-ua')) {
      if (google || /electron/i.test(v)) continue
      out[k] = v
    } else if (key === 'user-agent') {
      out[k] = google ? firefoxUserAgent(opts.platform) : cleanUserAgent(v, opts.appNames)
    } else {
      out[k] = v
    }
  }
  return out
}

/** Which UA a tab's webContents should use for a main-frame navigation to `url`. */
export function userAgentFor(url: string, opts: { compat: boolean; platform: string; chromeUA: string }): string {
  return opts.compat && isGoogleSignInUrl(url) ? firefoxUserAgent(opts.platform) : opts.chromeUA
}
