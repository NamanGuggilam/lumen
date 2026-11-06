/** Pure host helpers for the ad blocker's per-site exceptions. */

/** "  https://WWW.Example.com:8080/x " -> "www.example.com"; '' when nothing usable. */
export function normalizeHost(input: string): string {
  let s = input.trim().toLowerCase()
  if (!s) return ''
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) {
    try {
      s = new URL(s).hostname
    } catch {
      return ''
    }
  } else {
    s = s.split(/[/?#]/)[0] ?? ''
    // strip port (but leave IPv6 literals like [::1] alone)
    if (!s.startsWith('[')) s = s.replace(/:\d+$/, '')
  }
  s = s.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '')
  return /^[a-z0-9._\-[\]:]+$/.test(s) ? s : ''
}

/** Normalized, de-duplicated exception hosts (invalid entries dropped). */
export function normalizeExceptions(hosts: readonly string[]): string[] {
  return [...new Set(hosts.map(normalizeHost).filter(Boolean))]
}

/** True when `host` equals an exception host or is a subdomain of it ("a.b.com" vs "b.com"). */
export function hostMatchesException(host: string, exceptions: ReadonlySet<string> | readonly string[]): boolean {
  const h = normalizeHost(host)
  if (!h) return false
  const set: ReadonlySet<string> = Array.isArray(exceptions) ? new Set(exceptions as string[]) : (exceptions as ReadonlySet<string>)
  let cur = h
  for (;;) {
    if (set.has(cur)) return true
    const dot = cur.indexOf('.')
    if (dot < 0) return false
    cur = cur.slice(dot + 1)
  }
}

export function hostOfUrl(url: string | undefined | null): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/**
 * Equivalent allow filters in ABP syntax (`@@||host^$document` disables blocking on that page and
 * its subresources). Not used at runtime: the request wrapper in ContentBlocker is more robust (the
 * engine would only see `referrer`, which pages can strip). Kept for tests/diagnostics.
 */
export function exceptionFilters(hosts: readonly string[]): string[] {
  return normalizeExceptions(hosts).map((h) => `@@||${h}^$document`)
}
