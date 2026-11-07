/**
 * Ordering and merging for webRequest (pure, unit-tested). Owner decisions:
 *  - extensions see and act on a request first; the ad blocker coexists (either cancelling cancels;
 *    an extension redirect is honoured unless the target is ad-blocked);
 *  - Lumen's identity headers (UA, client hints, Accept-CH, Google sign-in rewrite, DNT) are applied LAST.
 */

export interface ChromeHeader {
  name: string
  value?: string
}

/** What one extension answered to a blocking event. */
export interface BlockingResult {
  cancel?: boolean
  redirectUrl?: string
  requestHeaders?: ChromeHeader[]
  responseHeaders?: ChromeHeader[]
  authCredentials?: { username: string; password: string }
}

export type Verdict = { cancel: true } | { redirectURL: string } | Record<string, never>

export function toChromeHeaders(rec: Record<string, string | string[]> | undefined): ChromeHeader[] {
  const out: ChromeHeader[] = []
  for (const [name, v] of Object.entries(rec ?? {})) {
    if (Array.isArray(v)) for (const x of v) out.push({ name, value: x })
    else out.push({ name, value: v })
  }
  return out
}

/** Request headers: one value per name (duplicates join with ", "). Names keep the extension's casing. */
export function fromChromeRequestHeaders(list: ChromeHeader[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const h of list) {
    if (typeof h?.name !== 'string' || typeof h.value !== 'string') continue
    const key = Object.keys(out).find((k) => k.toLowerCase() === h.name.toLowerCase())
    if (key) out[key] = `${out[key]}, ${h.value}`
    else out[h.name] = h.value
  }
  return out
}

export function fromChromeResponseHeaders(list: ChromeHeader[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const h of list) {
    if (typeof h?.name !== 'string' || typeof h.value !== 'string') continue
    const key = Object.keys(out).find((k) => k.toLowerCase() === h.name.toLowerCase()) ?? h.name
    ;(out[key] ??= []).push(h.value)
  }
  return out
}

export interface HeaderDelta {
  set: Map<string, ChromeHeader[]> // lower-case name -> new values
  remove: Set<string>
}

function group(l: ChromeHeader[]): Map<string, ChromeHeader[]> {
  const m = new Map<string, ChromeHeader[]>()
  for (const h of l) {
    if (typeof h?.name !== 'string') continue
    const k = h.name.toLowerCase()
    const cur = m.get(k)
    if (cur) cur.push(h)
    else m.set(k, [h])
  }
  return m
}
const sameValues = (a: ChromeHeader[] = [], b: ChromeHeader[] = []) => a.length === b.length && a.every((h, i) => h.value === b[i]!.value)

/** What an extension changed relative to the headers it was given. */
export function diffHeaders(before: ChromeHeader[], after: ChromeHeader[]): HeaderDelta {
  const b = group(before)
  const a = group(after)
  const set = new Map<string, ChromeHeader[]>()
  const remove = new Set<string>()
  for (const [k, v] of a) if (!sameValues(b.get(k), v)) set.set(k, v)
  for (const k of b.keys()) if (!a.has(k)) remove.add(k)
  return { set, remove }
}

export function applyDelta(headers: ChromeHeader[], d: HeaderDelta): ChromeHeader[] {
  const out = headers.filter((h) => !d.remove.has(h.name.toLowerCase()) && !d.set.has(h.name.toLowerCase()))
  for (const v of d.set.values()) out.push(...v)
  return out
}

/**
 * Combine the answers of several extensions (each saw the same original request):
 * cancel from anyone wins; the first redirect (extension order) wins; header edits are applied as deltas in order;
 * the first auth credentials win.
 */
export function combineResults(
  results: (BlockingResult | null | undefined)[],
  original: { requestHeaders?: ChromeHeader[]; responseHeaders?: ChromeHeader[] },
): BlockingResult {
  const out: BlockingResult = {}
  let req = original.requestHeaders
  let res = original.responseHeaders
  let reqChanged = false
  let resChanged = false
  for (const r of results) {
    if (!r || typeof r !== 'object') continue
    if (r.cancel === true) out.cancel = true
    if (typeof r.redirectUrl === 'string' && r.redirectUrl && !out.redirectUrl) out.redirectUrl = r.redirectUrl
    if (r.authCredentials && !out.authCredentials && typeof r.authCredentials.username === 'string') out.authCredentials = r.authCredentials
    if (Array.isArray(r.requestHeaders) && original.requestHeaders) {
      req = applyDelta(req!, diffHeaders(original.requestHeaders, r.requestHeaders))
      reqChanged = true
    }
    if (Array.isArray(r.responseHeaders) && original.responseHeaders) {
      res = applyDelta(res!, diffHeaders(original.responseHeaders, r.responseHeaders))
      resChanged = true
    }
  }
  if (reqChanged) out.requestHeaders = req
  if (resChanged) out.responseHeaders = res
  return out
}

/**
 * onBeforeRequest: extension first, then the ad blocker. `own(url)` is the blocker's verdict for a URL.
 * Extension cancel -> cancel. Extension redirect -> the redirect unless the blocker would block/redirect the target.
 * Otherwise the blocker decides for the original URL.
 */
export function mergeBeforeRequest(ext: BlockingResult | null, url: string, own: (url: string) => Verdict): Verdict {
  if (ext?.cancel) return { cancel: true }
  if (ext?.redirectUrl) {
    const v = own(ext.redirectUrl)
    return 'cancel' in v || 'redirectURL' in v ? v : { redirectURL: ext.redirectUrl }
  }
  return own(url)
}

/** Headers that identify the browser. Extensions can read them but not change them. */
export const IDENTITY_HEADER = /^(user-agent|sec-ch-ua(-[a-z-]+)?)$/i

/**
 * After an extension edited request headers: put the identity headers back exactly as they were before the
 * extension ran (the Lumen pass that follows re-derives client hints and Google sign-in rewrites from them).
 */
export function restoreIdentityHeaders(before: Record<string, string>, afterExt: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(afterExt)) if (!IDENTITY_HEADER.test(k)) out[k] = v
  for (const [k, v] of Object.entries(before)) if (IDENTITY_HEADER.test(k)) out[k] = v
  return out
}

/** Resolve to `fallback` if `p` does not settle within `ms` (a slow extension must never stall loading). */
export function withBudget<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      () => {
        clearTimeout(t)
        resolve(fallback)
      },
    )
  })
}
