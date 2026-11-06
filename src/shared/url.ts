// Common TLDs plus a cheap rule for any 2–24 letter TLD when the input has
// no spaces and contains a dot. Keeps "notes.txt"-style false positives rare
// enough while recognizing nearly every real host.
const FILE_LIKE = new Set(['txt', 'md', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'js', 'ts', 'py', 'json', 'zip', 'doc', 'docx'])

const SCHEME_RAW = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
/** "localhost:3000" or "example.com:8080/x" look like a scheme but are host:port. */
const HOST_PORT = /^[a-zA-Z0-9.-]+:\d+(?:[/?#]|$)/
const SCHEME = { test: (s: string) => SCHEME_RAW.test(s) && !HOST_PORT.test(s) }
const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'file:', 'about:', 'data:', 'view-source:', 'chrome:', 'lumen:'])

export type ResolvedInput = { kind: 'url'; url: string } | { kind: 'search'; url: string; query: string }

export function looksLikeUrl(input: string): boolean {
  const s = input.trim()
  if (!s || /\s/.test(s)) return false
  if (SCHEME.test(s)) {
    try {
      const u = new URL(s)
      // "foo:bar" is not a URL the user meant; only accept known schemes.
      return ALLOWED_SCHEMES.has(u.protocol)
    } catch {
      return false
    }
  }
  const host = s.split(/[/?#]/)[0]!
  const hostNoPort = host.replace(/:\d+$/, '')
  if (hostNoPort === 'localhost') return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostNoPort)) return true
  if (/^\[[0-9a-fA-F:]+\]$/.test(hostNoPort)) return true
  const m = hostNoPort.match(/^([a-zA-Z0-9-]+\.)+([a-zA-Z]{2,24})$/)
  if (!m) return false
  const tld = m[2]!.toLowerCase()
  return !FILE_LIKE.has(tld)
}

export function resolveInput(input: string, searchTemplate: string): ResolvedInput {
  const s = input.trim()
  if (looksLikeUrl(s)) {
    if (SCHEME.test(s)) return { kind: 'url', url: s }
    const isLocal = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[)/.test(s)
    return { kind: 'url', url: `${isLocal ? 'http' : 'https'}://${s}` }
  }
  return { kind: 'search', query: s, url: searchTemplate.replace('%s', encodeURIComponent(s)) }
}

/** Short display form: host + path, no scheme, no trailing slash. */
export function displayUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return url
    const path = u.pathname === '/' ? '' : u.pathname
    return `${u.host.replace(/^www\./, '')}${path}${u.search}`
  } catch {
    return url
  }
}
