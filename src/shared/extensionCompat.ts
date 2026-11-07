/**
 * Phase 7b extension compatibility: constants + pure helpers shared by main (no Electron imports).
 * Behaviour values live here (not in settings.ts) because adding settings needs a SETTINGS_VERSION bump.
 */

/** How long a blocking webRequest listener may take before the request proceeds without it. */
export const WEBREQUEST_BUDGET_MS = 1500
/** launchWebAuthFlow with interactive:false: how long to wait for a silent redirect before giving up. */
export const AUTH_SILENT_TIMEOUT_MS = 8000
/** chrome.permissions.request: no answer in this long counts as Deny. */
export const PERMISSION_PROMPT_TIMEOUT_MS = 120_000
/** Message Chrome gives when a native messaging host is missing or refuses the extension. */
export const NATIVE_HOST_NOT_FOUND = 'Specified native messaging host not found.'
/** Internal router event name (extension contexts only, never exposed to pages). */
export const WR_EVENT = 'lumenWebRequest'

/** Electron resourceType -> chrome.webRequest ResourceType. */
const TYPES: Record<string, string> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'csp_report',
  media: 'media',
  webSocket: 'websocket',
  other: 'other',
}
export function chromeResourceType(electronType: string): string {
  return TYPES[electronType] ?? 'other'
}

/** Escapes a match-pattern glob segment. */
const rx = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')

/** Chrome extension match pattern (https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns). */
export function matchesPattern(pattern: string, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const scheme = u.protocol.slice(0, -1)
  if (pattern === '<all_urls>') return ['http', 'https', 'ws', 'wss', 'ftp', 'file'].includes(scheme)
  const m = /^(\*|https?|wss?|ftp|file):\/\/([^/]*)(\/.*)$/.exec(pattern)
  if (!m) return false
  const [, ps, ph, pp] = m as unknown as [string, string, string, string]
  if (ps === '*' ? !['http', 'https', 'ws', 'wss'].includes(scheme) : ps !== scheme) return false
  if (scheme !== 'file') {
    const host = u.hostname
    if (ph === '*') {
      /* any host */
    } else if (ph.startsWith('*.')) {
      const base = ph.slice(2).toLowerCase()
      if (host !== base && !host.endsWith(`.${base}`)) return false
    } else if (host !== ph.toLowerCase()) return false
  }
  return new RegExp(`^${rx(pp)}$`).test(u.pathname + u.search)
}

export function matchesAnyPattern(patterns: readonly string[], url: string): boolean {
  return patterns.some((p) => matchesPattern(p, url))
}

export interface ExtManifestLike {
  manifest_version?: number
  permissions?: unknown
  host_permissions?: unknown
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Hosts an extension may touch: host_permissions plus URL-looking entries in permissions (MV2). */
export function hostPatterns(m: ExtManifestLike): string[] {
  return [...strings(m.host_permissions), ...strings(m.permissions).filter((p) => p === '<all_urls>' || p.includes('://'))]
}

/** Requests Chrome never shows extensions (the Web Store, other extensions' pages). */
export function isHiddenFromExtensions(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol === 'chrome-extension:' || u.protocol === 'devtools:' || u.protocol === 'lumen:') return true
    if (u.hostname === 'chromewebstore.google.com' || u.hostname === 'clients2.google.com') return true
    if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true
  } catch {
    return true
  }
  return false
}

/** Can this extension observe (and, if allowed, act on) a request to `url`? Needs `webRequest` plus host access. */
export function extensionCanSee(m: ExtManifestLike, url: string): boolean {
  if (!strings(m.permissions).includes('webRequest')) return false
  if (isHiddenFromExtensions(url)) return false
  return matchesAnyPattern(hostPatterns(m), url)
}

/**
 * Blocking listeners: MV2 with webRequestBlocking. MV3 has no general blocking (Chrome only allows it for
 * policy-installed extensions); the one exception is onAuthRequired with webRequestAuthProvider.
 */
export function blockingAllowed(m: ExtManifestLike, event: string): boolean {
  const perms = strings(m.permissions)
  if (m.manifest_version === 3) return event === 'onAuthRequired' && perms.includes('webRequestAuthProvider')
  return perms.includes('webRequestBlocking')
}

export interface WrFilter {
  urls: string[]
  types?: string[]
  tabId?: number
  windowId?: number
}

export function filterMatches(f: WrFilter, d: { url: string; type: string; tabId: number; windowId?: number }): boolean {
  if (!matchesAnyPattern(f.urls, d.url)) return false
  if (f.types && f.types.length > 0 && !f.types.includes(d.type)) return false
  if (typeof f.tabId === 'number' && f.tabId !== d.tabId) return false
  if (typeof f.windowId === 'number' && d.windowId !== undefined && f.windowId !== d.windowId) return false
  return true
}
