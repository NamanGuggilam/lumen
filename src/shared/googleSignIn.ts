/**
 * Clean Google sign-in (pure rules). A tab heading to Google's sign-in pages is diverted into a bare, separate
 * session (see src/main/signin/cleanSignIn.ts); these decide when to divert and when sign-in has finished.
 */
const SIGNIN_PATHS = [/^\/ServiceLogin/i, /^\/v3\/signin\//i, /^\/signin\//i, /^\/AccountChooser/i, /^\/InteractiveLogin/i, /^\/AddSession/i]

/** True for top-level Google sign-in entry pages. Not for "Sign in with Google" OAuth on other sites (needs its opener). */
export function isGoogleSignInEntry(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.hostname !== 'accounts.google.com') return false
  if (/oauth|\/o\//i.test(u.pathname)) return false
  if (/^\/v3\/signin\/(rejected|challenge\/)/i.test(u.pathname)) return SIGNIN_PATHS.some((r) => r.test(u.pathname))
  return SIGNIN_PATHS.some((r) => r.test(u.pathname))
}

/** Hosts that are still part of the sign-in hand-off (cookie-setting hops), not the destination. */
function isSignInHop(u: URL): boolean {
  if (/^accounts\./i.test(u.hostname)) return true // accounts.google.com, accounts.youtube.com, accounts.google.<cc>
  if (/\/accounts\/SetSID/i.test(u.pathname) || /\/CheckCookie/i.test(u.pathname)) return true
  return false
}

/** Sign-in is done once the flow lands on a real destination (http(s), not a sign-in/cookie hop). */
export function isSignInFinished(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  return !isSignInHop(u)
}

export interface CookieLike {
  name: string
  value: string
  domain?: string
  hostOnly?: boolean
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
}

/** Electron cookies.set() details recreating a cookie read with cookies.get() (pure). */
export function cookieSetDetails(c: CookieLike): Record<string, unknown> {
  const host = (c.domain ?? '').replace(/^\./, '')
  const path = c.path || '/'
  const d: Record<string, unknown> = { url: `${c.secure ? 'https' : 'http'}://${host}${path}`, name: c.name, value: c.value, path, secure: !!c.secure, httpOnly: !!c.httpOnly }
  // __Host- cookies must not carry a Domain; host-only cookies keep being host-only.
  if (!c.name.startsWith('__Host-') && !c.hostOnly && c.domain) d.domain = c.domain
  if (c.expirationDate) d.expirationDate = c.expirationDate
  if (c.sameSite && c.sameSite !== 'unspecified') d.sameSite = c.sameSite
  return d
}
