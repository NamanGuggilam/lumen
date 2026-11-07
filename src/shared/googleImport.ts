/**
 * Import Google sign-in from Vivaldi / Chrome (pure; shared by main and the renderer).
 * Only Google sign-in cookies are ever imported: google.com (and subdomains) and youtube.com (and subdomains).
 */
export const GOOGLE_IMPORT_BROWSERS = ['vivaldi', 'chrome'] as const
export type GoogleImportBrowser = (typeof GOOGLE_IMPORT_BROWSERS)[number]

export const GOOGLE_IMPORT_BROWSER_NAMES: Record<GoogleImportBrowser, string> = { vivaldi: 'Vivaldi', chrome: 'Chrome' }

/** Keychain generic-password service holding each browser's cookie-encryption password (macOS). */
export const SAFE_STORAGE_SERVICE: Record<GoogleImportBrowser, string> = {
  vivaldi: 'Vivaldi Safe Storage',
  chrome: 'Chrome Safe Storage',
}

export interface GoogleImportProfile {
  /** Directory name inside the browser's data folder ("Default", "Profile 2"). */
  id: string
  name: string
  /** Signed-in Google account email, when cheaply readable from the profile's Preferences. */
  email?: string
}
export interface GoogleImportSource {
  id: GoogleImportBrowser
  name: string
  profiles: GoogleImportProfile[]
}

export interface GoogleImportResult {
  ok: boolean
  imported: number
  /** Account the cookies belong to, when known. */
  email?: string
  error?: string
}

const IMPORT_DOMAINS = ['google.com', 'youtube.com']

/** True for google.com, youtube.com and any subdomain (accounts.google.com, accounts.youtube.com, ...). Nothing else. */
export function isGoogleSignInHost(hostKey: string): boolean {
  const h = hostKey.replace(/^\./, '').toLowerCase()
  return IMPORT_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`))
}

/** Google's "this browser may not be secure" block page (main-frame navigation to it). */
export function isGoogleBlockedUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.hostname !== 'accounts.google.com') return false
    return /\/signin\/(?:v\d\/)?(?:rejected|deniedsigninrejected)/i.test(u.pathname)
  } catch {
    return false
  }
}

/** Where the user was heading before Google blocked them: the `continue` param (http/https only), else null. */
export function continueUrlOf(url: string): string | null {
  try {
    const c = new URL(url).searchParams.get('continue')
    if (!c) return null
    const u = new URL(c)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return isGoogleBlockedUrl(c) ? null : u.toString()
  } catch {
    return null
  }
}

/** Which installed source the block-page card offers: Vivaldi first, else Chrome, else none. */
export function preferredSource(sources: Pick<GoogleImportSource, 'id'>[]): GoogleImportBrowser | null {
  for (const b of GOOGLE_IMPORT_BROWSERS) if (sources.some((s) => s.id === b)) return b
  return null
}

/** Human message for a failed `security find-generic-password` (pure). */
export function keychainErrorMessage(browser: GoogleImportBrowser, e: { code?: number | string | null; killed?: boolean; stderr?: string }): string {
  const name = GOOGLE_IMPORT_BROWSER_NAMES[browser]
  const err = e.stderr ?? ''
  if (e.killed) return `Timed out waiting for the Keychain prompt. Try again and click Allow.`
  if (e.code === 44 || /could not be found/i.test(err)) return `${name} has no saved encryption key in your Keychain, so there is nothing to import.`
  if (e.code === 51 || e.code === 128 || /user canceled|denied|not allowed|interaction/i.test(err)) return `Keychain access was denied. Try again and click Allow to let Lumen read ${name}'s sign-in.`
  return `Could not read ${name}'s key from the Keychain.`
}
