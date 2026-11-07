/** Chromium net error codes → the few page kinds Lumen shows. Pure and tested. */

export type NetErrorKind = 'offline' | 'dns' | 'timeout' | 'refused' | 'reset' | 'cert' | 'other'

/** What the chrome renderer needs to draw an error page for a tab. Live only, never persisted. */
export interface LoadErrorInfo {
  kind: NetErrorKind
  /** Chromium net error code (negative). */
  code: number
  /** The URL that failed. */
  url: string
  /** Host (with port when not default) for display. */
  host: string
  /** Certificate errors only: plain-words reason. */
  reason?: string
  /** Certificate errors only: "Proceed anyway" is available (https page in a normal tab, fingerprint known). */
  canProceed?: boolean
}

/** Codes that are not failures the user should see: aborted by a newer navigation, blocked by us (ad block). */
const IGNORED = new Set([-3, -20])

const OFFLINE = new Set([-106])
const DNS = new Set([-105, -137, -801])
const TIMEOUT = new Set([-7, -118])
const REFUSED = new Set([-102, -109])
const RESET = new Set([-100, -101, -104, -21, -324])

export function isCertCode(code: number): boolean {
  return code <= -200 && code >= -299
}

/** null = not an error worth a page (ABORTED and blocked-by-client). */
export function classifyNetError(code: number): NetErrorKind | null {
  if (!Number.isFinite(code) || code >= 0 || IGNORED.has(code)) return null
  if (OFFLINE.has(code)) return 'offline'
  if (DNS.has(code)) return 'dns'
  if (TIMEOUT.has(code)) return 'timeout'
  if (REFUSED.has(code)) return 'refused'
  if (RESET.has(code)) return 'reset'
  if (isCertCode(code)) return 'cert'
  return 'other'
}

/** Should a failed load produce a page? Only main-frame failures do; subframes never. */
export function shouldShowError(code: number, isMainFrame: boolean): boolean {
  return isMainFrame && classifyNetError(code) !== null
}

const CERT_REASONS: Record<number, string> = {
  [-200]: 'The certificate is for a different site name.',
  [-201]: 'The certificate has expired, or your clock is wrong.',
  [-202]: 'The certificate was not issued by an authority your device trusts.',
  [-203]: 'The certificate contains errors.',
  [-204]: 'The certificate has no way to check if it was revoked.',
  [-205]: 'Lumen could not check whether the certificate was revoked.',
  [-206]: 'The certificate has been revoked.',
  [-207]: 'The certificate is not valid.',
  [-208]: 'The certificate uses a weak signature.',
  [-210]: 'The certificate uses a name that is not unique.',
  [-212]: 'The certificate breaks the rules of its issuer.',
  [-213]: 'The certificate uses a weak key.',
  [-214]: 'The certificate is not valid for this name.',
  [-215]: 'The certificate is not trusted by the issuer.',
  [-217]: 'The certificate is too long-lived to be trusted.',
}

/** Plain words for a certificate error code. */
export function certReason(code: number): string {
  return CERT_REASONS[code] ?? 'The site’s certificate could not be verified.'
}

/** Page copy for each kind. `title` is serif; `body` is one plain sentence. */
export function errorCopy(kind: NetErrorKind): { title: string; body: string } {
  switch (kind) {
    case 'offline':
      return { title: 'You’re offline', body: 'Lumen can’t reach the internet. It will try again when you’re back online.' }
    case 'dns':
      return { title: 'Can’t find this site', body: 'The address couldn’t be found. Check the spelling, or your connection.' }
    case 'timeout':
      return { title: 'This site took too long', body: 'The server didn’t answer in time. It may be busy or down.' }
    case 'refused':
      return { title: 'Connection refused', body: 'The server is there but isn’t accepting connections.' }
    case 'reset':
      return { title: 'Connection interrupted', body: 'The connection was dropped before the page finished loading.' }
    case 'cert':
      return { title: 'This connection isn’t private', body: 'Lumen can’t confirm this site is who it says it is, so your information could be at risk.' }
    default:
      return { title: 'This page didn’t load', body: 'Something went wrong while loading it.' }
  }
}

/** Host for display, from a URL that may be malformed. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/** Build the page model for a failed main-frame load; null if no page should be shown. */
export function buildLoadError(code: number, url: string, isMainFrame: boolean): LoadErrorInfo | null {
  if (!shouldShowError(code, isMainFrame)) return null
  const kind = classifyNetError(code)!
  return { kind, code, url, host: hostOf(url), ...(kind === 'cert' ? { reason: certReason(code) } : {}) }
}
