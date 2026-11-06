/**
 * Registrable-domain matching without a public-suffix list. Good enough for common cases:
 * `co.uk`-style two-part TLDs and a few popular multi-tenant hosts (github.io, vercel.app, …).
 */

/** Second-level labels that, under a 2-letter ccTLD, form a public suffix (co.uk, com.au, ac.jp, …). */
const CC_SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'mil', 'nom'])

/** Hosts where every subdomain belongs to a different owner. */
const PRIVATE_SUFFIXES = new Set([
  'github.io',
  'gitlab.io',
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'workers.dev',
  'herokuapp.com',
  'blogspot.com',
  'web.app',
  'firebaseapp.com',
  'appspot.com',
  'azurewebsites.net',
  'fly.dev',
  'onrender.com',
])

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

/** Hostname → registrable domain (eTLD+1). IPs, bracketed IPv6 and single-label hosts are returned as-is. */
export function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (!host || host.includes(':') || host.startsWith('[') || IPV4.test(host)) return host
  const labels = host.split('.')
  if (labels.length <= 2) return host
  const last2 = labels.slice(-2).join('.')
  if (PRIVATE_SUFFIXES.has(last2)) return labels.slice(-3).join('.')
  const tld = labels[labels.length - 1] ?? ''
  if (tld.length === 2 && CC_SECOND_LEVEL.has(labels[labels.length - 2] ?? '')) return labels.slice(-3).join('.')
  return last2
}

function hostOf(u: string): string | null {
  try {
    return new URL(u).hostname || null
  } catch {
    return null
  }
}

/** True when both URLs belong to the same registrable domain. Unparsable input is never "same site". */
export function sameSite(a: string, b: string): boolean {
  const ha = hostOf(a)
  const hb = hostOf(b)
  if (!ha || !hb) return false
  return registrableDomain(ha) === registrableDomain(hb)
}

/** Display domain for the control bar (hostname without a leading www.). */
export function displayDomain(u: string): string {
  const h = hostOf(u)
  return h ? h.replace(/^www\./, '') : ''
}
