/** Plain-language lines for extension permissions (pure). Used by the runtime permission prompt. */

const LINES: Record<string, string> = {
  tabs: 'See the addresses and titles of your open tabs',
  activeTab: 'Use the page you are on when you click it',
  history: 'Read and change your browsing history',
  bookmarks: 'Read and change your bookmarks',
  cookies: 'Read and change cookies',
  downloads: 'Manage your downloads',
  notifications: 'Show notifications',
  clipboardRead: 'Read what you copy',
  clipboardWrite: 'Change what you copy',
  storage: 'Store its own data',
  unlimitedStorage: 'Store a lot of its own data',
  webRequest: 'See the requests your pages make',
  webRequestBlocking: 'Block or change requests your pages make',
  webRequestAuthProvider: 'Supply sign-in details for sites that ask',
  declarativeNetRequest: 'Block requests your pages make',
  nativeMessaging: 'Talk to other apps on this Mac',
  identity: 'Sign you in to websites',
  management: 'Manage your other extensions',
  proxy: 'Control how Lumen connects to the internet',
  sidePanel: 'Show a panel beside the page',
  scripting: 'Run code on pages it can access',
  geolocation: 'Know your location',
  contextMenus: 'Add items to the right-click menu',
  fontSettings: 'Read and change font settings',
  topSites: 'See your most visited sites',
  tabGroups: 'Manage your tab groups',
  privacy: 'Change privacy settings',
  debugger: 'Debug pages',
}

function describeOrigin(o: string): string {
  if (o === '<all_urls>' || o === '*://*/*' || o === 'http://*/*' || o === 'https://*/*') return 'Read and change all your data on all websites'
  const m = /^(?:\*|https?|wss?|ftp|file):\/\/([^/]+)\//.exec(o)
  const host = m?.[1]?.replace(/^\*\./, '')
  return host && host !== '*' ? `Read and change your data on ${host}` : `Read and change your data on ${o}`
}

export interface PermissionRequestLike {
  permissions?: readonly string[]
  origins?: readonly string[]
}

/** Deduplicated, ordered plain-language lines (sites first). Unknown permissions are named, never hidden. */
export function describePermissions(req: PermissionRequestLike): string[] {
  const out: string[] = []
  const add = (s: string) => {
    if (!out.includes(s)) out.push(s)
  }
  for (const o of req.origins ?? []) add(describeOrigin(o))
  for (const p of req.permissions ?? []) add(LINES[p] ?? `Use the "${p}" permission`)
  return out
}
