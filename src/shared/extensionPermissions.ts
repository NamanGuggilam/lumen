/** Pure helpers over an extension manifest: plain-language permission lines, proxy detection, icon choice. No Electron. */

export interface ManifestLike {
  name?: string
  version?: string
  permissions?: unknown
  optional_permissions?: unknown
  host_permissions?: unknown
  optional_host_permissions?: unknown
  content_scripts?: unknown
  icons?: unknown
  action?: unknown
  browser_action?: unknown
  default_locale?: string
  [k: string]: unknown
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** True when the extension asks for chrome.proxy now or later (Lumen refuses these: the API is a stub in Electron). */
export function hasProxyPermission(m: ManifestLike): boolean {
  return strings(m.permissions).includes('proxy') || strings(m.optional_permissions).includes('proxy')
}

const ALL_SITES = new Set(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*', '*://*/', 'https://*/', 'http://*/'])
const looksLikeHost = (p: string): boolean => p === '<all_urls>' || /^(\*|https?|wss?|ftp|file):\/\//.test(p)

function hostOf(pattern: string): string | null {
  const m = /^(?:\*|https?|wss?|ftp):\/\/([^/]+)/.exec(pattern)
  if (!m) return pattern.startsWith('file://') ? 'local files' : null
  return m[1]!.replace(/^\*\./, '')
}

/** Host patterns the extension can touch: host_permissions, URL-like permissions and content-script matches. */
export function hostPatterns(m: ManifestLike): string[] {
  const out = [...strings(m.host_permissions), ...strings(m.permissions).filter(looksLikeHost)]
  if (Array.isArray(m.content_scripts))
    for (const cs of m.content_scripts) if (cs && typeof cs === 'object') out.push(...strings((cs as { matches?: unknown }).matches))
  return out
}

/** Permission name -> plain line. Several names can share a line (deduped). Names with no line are not scary on their own. */
const LINES: [string[], string][] = [
  [['nativeMessaging'], 'Talk to apps on {computer}'],
  [['history'], 'Read your browsing history'],
  [['tabs'], 'See the addresses and titles of the pages you visit'],
  [['webNavigation'], 'See the pages you navigate to'],
  [['topSites'], 'Read the sites you visit most'],
  [['sessions'], 'See your recently closed tabs'],
  [['bookmarks'], 'Read and change your bookmarks'],
  [['readingList'], 'Read and change your reading list'],
  [['cookies'], 'Read and change cookies (including sign-in sessions) on sites it can access'],
  [['webRequest', 'webRequestBlocking', 'webRequestAuthProvider'], 'See and change the requests pages make'],
  [['declarativeNetRequest', 'declarativeNetRequestWithHostAccess', 'declarativeNetRequestFeedback'], 'Block or change content on pages'],
  [['downloads', 'downloads.open', 'downloads.ui'], 'Manage your downloads'],
  [['clipboardRead'], 'Read what you copy and paste'],
  [['clipboardWrite'], 'Change what you copy'],
  [['geolocation'], 'Know your location'],
  [['notifications'], 'Show notifications'],
  [['management'], 'See and manage your other extensions'],
  [['privacy'], 'Change your privacy settings'],
  [['proxy'], 'Control how Lumen connects to the internet'],
  [['contentSettings'], 'Change site settings such as cookies, JavaScript and pop-ups'],
  [['browsingData'], 'Delete your browsing data'],
  [['debugger'], 'Debug and take over the pages you visit'],
  [['desktopCapture'], 'Capture what is on your screen'],
  [['tabCapture', 'pageCapture'], 'Capture the contents of your tabs'],
  [['identity', 'identity.email'], 'Know your account email and sign you in'],
  [['activeTab'], 'Read and change the page you are on when you use it'],
  [['contextMenus'], 'Add items to the right-click menu'],
  [['sidePanel'], 'Show a side panel'],
  [['search'], 'Search with your default search engine'],
  [['system.cpu', 'system.display', 'system.memory', 'system.storage'], 'See details about this computer'],
  [['tts', 'ttsEngine'], 'Use text to speech'],
  [['fontSettings'], 'Change your font settings'],
]

export interface DescribeOptions {
  /** Wording for the machine ("this Mac", "this computer"). */
  computer?: string
}

/** Plain-language lines shown on the install card. Sites first, then everything else in a stable order. */
export function describePermissions(m: ManifestLike, opts: DescribeOptions = {}): string[] {
  const computer = opts.computer ?? 'this Mac'
  const lines: string[] = []
  const hosts = hostPatterns(m)
  if (hosts.some((h) => ALL_SITES.has(h))) lines.push('Read and change all your data on all websites')
  else {
    const names = [...new Set(hosts.map(hostOf).filter((h): h is string => !!h))]
    if (names.length === 1) lines.push(`Read and change your data on ${names[0]}`)
    else if (names.length > 1) {
      const shown = names.slice(0, 3).join(', ')
      lines.push(names.length > 3 ? `Read and change your data on ${shown} and ${names.length - 3} more sites` : `Read and change your data on ${shown}`)
    }
  }
  const perms = new Set(strings(m.permissions))
  for (const [names, text] of LINES) if (names.some((n) => perms.has(n))) lines.push(text.replace('{computer}', computer))
  if (strings(m.optional_permissions).length > 0 || strings(m.optional_host_permissions).length > 0)
    lines.push('May ask for more access later')
  return lines
}

/** `__MSG_key__` -> the message in `messages` (a _locales/<lang>/messages.json object); anything else is returned unchanged. */
export function resolveMessage(value: string, messages: Record<string, { message?: string }> | null): string {
  const m = /^__MSG_(.+)__$/.exec(value)
  if (!m || !messages) return value
  const hit = Object.entries(messages).find(([k]) => k.toLowerCase() === m[1]!.toLowerCase())
  return hit?.[1]?.message ?? value
}

/** Best icon path for ~`target` px from a `{ "16": "a.png", "48": "b.png" }` map: the largest not above target, else the smallest. */
export function pickIconPath(icons: unknown, target = 48): string | null {
  if (typeof icons === 'string') return icons
  if (!icons || typeof icons !== 'object') return null
  const entries = Object.entries(icons as Record<string, unknown>)
    .map(([k, v]) => [Number(k), v] as const)
    .filter((e): e is readonly [number, string] => Number.isFinite(e[0]) && typeof e[1] === 'string')
    .sort((a, b) => a[0] - b[0])
  if (entries.length === 0) return null
  const fit = entries.filter((e) => e[0] <= target)
  return (fit.length ? fit[fit.length - 1]! : entries[0]!)[1]
}

/** chrome.action badge colour (CSS string or [r,g,b,a] array) -> CSS colour, or null. */
export function normalizeBadgeColor(c: unknown): string | null {
  if (typeof c === 'string') return c.trim() || null
  if (Array.isArray(c) && c.length >= 3 && c.every((n) => typeof n === 'number')) {
    const [r, g, b, a = 255] = c as number[]
    return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`
  }
  return null
}

/** A runtime chrome.permissions.request ({ permissions, origins }), in the same plain language as the install card. */
export function describePermissionRequest(req: { permissions?: readonly string[]; origins?: readonly string[] }, opts: DescribeOptions = {}): string[] {
  const lines = describePermissions({ permissions: [...(req.permissions ?? [])], host_permissions: [...(req.origins ?? [])] }, opts)
  // A runtime grant must never include something the card didn't mention: name anything without a line.
  const described = new Set(LINES.flatMap(([names]) => names))
  for (const p of req.permissions ?? []) if (!described.has(p) && !looksLikeHost(p)) lines.push(`Use the "${p}" permission`)
  return lines
}
