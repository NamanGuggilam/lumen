import type { TrailDay, TrailStep } from './trail'
import type { CommandId } from './commands'
import type { ArchivedTab, BrowserSnapshot, ID, PanelDef } from './model'
import type { DeepPartial, Settings } from './settings'
import type { DownloadEntry, DownloadsPayload } from './downloads'
import type { ExtensionInfo, ExtensionPermissionPrompt, ExtensionsUpdate, InstallPreview } from './extensions'
import type { Profile } from './profiles'
import type { PermissionDecision, PermissionPromptPayload, PromptKind, SitePermission } from './permissions'
import type { BrowserId, ChromeImportResult, DefaultBrowserResult, OnboardingInfo } from './onboarding'
import type { GoogleImportBrowser, GoogleImportResult, GoogleImportSource } from './googleImport'
import type { AutofillCard, PasswordImportResult, PasswordsListing } from './passwords'
import type { PaletteAction, PaletteHistoryEntry, PaletteIndex } from './palette'
import type { PageContentMatch } from './pageSearch'
import type { OutlineItem, RecentPage } from './sidebarExtras'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Everything the renderer mirrors. */
export type UiState = BrowserSnapshot

/** A context-menu entry shown as a NATIVE menu (always above the page views; submenus open to the right). */
export interface MenuSpec {
  label: string
  disabled?: boolean
  /** Dimmer second line (e.g. the resolved snooze time). */
  secondary?: string
  submenu?: MenuSpec[]
  /** A divider line (no label, never picked). */
  separator?: boolean
}

export type OverlayKind = 'url' | 'sidebar' | 'toast' | 'autofill' | 'find' | 'pageTools' | 'dropzones' | 'palette' | 'peek' | 'permission' | 'siteinfo' | 'extensions' | 'extensionPopup' | 'extensionPermission'

export interface OverlayShowPayload {
  kind: OverlayKind
  seq: number
  /** 'navigate' edits the active tab's URL; 'newTab' opens what you type in a new tab. */
  mode: 'navigate' | 'newTab'
  url: string
  /** Where the page sits in window coordinates, so the overlay can align to it. */
  contentRect: Rect
  style: 'glass' | 'solid'
  /** dropzones kind: which page edge is targeted while dragging a tab. */
  dropzone?: 'left' | 'right' | null
  edgeFraction?: number
}

export interface OverlaySnapshot {
  seq: number
  dataUrl: string
  rect: Rect
}

/** What the site-info popover shows for a tab. `supported` is false for pages without a web host (lumen://, data:, blank). */
export interface SiteInfo {
  supported: boolean
  host: string
  secure: boolean
  /** Requests the ad blocker stopped on the current page (resets on each new page). */
  blocked: number
  /** The global Settings → Privacy switch. */
  adblockEnabled: boolean
  /** True when this site is in the exceptions list (blocking off here). */
  allowed: boolean
}

/** Renderer → main request/response channels: [payload, result]. */
export interface InvokeMap {
  'state:get': [void, UiState]
  'layout:setContentRect': [Rect, void]
  'layout:setSidebar': [{ width?: number; collapsed?: boolean }, void]
  'tab:navigate': [{ tabId?: string; input: string; newTab?: boolean }, void]
  'tab:create': [{ url?: string; spaceId?: ID; parentId?: ID; activate?: boolean }, void]
  'tab:activate': [{ tabId: ID }, void]
  'tab:close': [{ tabId: ID }, void]
  /** Done: archive now (restorable). Locked tabs refuse with a toast. */
  'tab:archive': [{ tabId: ID }, void]
  'tab:lock': [{ tabId: ID }, void]
  'tab:unlock': [{ tabId: ID }, void]
  'tab:rename': [{ tabId: ID; title: string | null }, void]
  'tab:indent': [{ tabId: ID }, void]
  'tab:outdent': [{ tabId: ID }, void]
  'tab:setCollapsed': [{ tabId: ID; collapsed: boolean }, void]
  'tab:moveToSpace': [{ tabId: ID; spaceId: ID }, void]
  'inbox:open': [void, void]
  'archive:list': [{ query?: string }, ArchivedTab[]]
  'tab:move': [{ tabId: ID; spaceId?: ID; parentId?: ID | null; folderId?: ID | null; pinned?: boolean; index: number }, void]
  'tab:duplicate': [{ tabId: ID }, void]
  // Sigma-style sidebar (#4): folders in the Tabs section.
  'folder:create': [{ spaceId?: ID; name?: string; tabIds?: ID[]; index?: number; group?: boolean; color?: string }, { folderId: ID }]
  /** Colour a folder or tab group; `group: false` saves a group as a folder, `true` makes a folder a temporary group. */
  'folder:setStyle': [{ folderId: ID; color?: string | null; group?: boolean }, void]
  'folder:rename': [{ folderId: ID; name: string }, void]
  /** Smart folder: site rules (empty = plain folder). Matching loose tabs in its Space move in. */
  'folder:setRules': [{ folderId: ID; rules: string[] }, void]
  /** "Create folder" on a folder suggestion: a smart folder for the site, holding its loose tabs. */
  'folder:fromSuggestion': [{ spaceId: ID; site: string }, void]
  'folder:setCollapsed': [{ folderId: ID; collapsed: boolean }, void]
  /** closeTabs: archive its tabs too; otherwise they move out of the folder in place. */
  'folder:delete': [{ folderId: ID; closeTabs?: boolean }, void]
  'folder:move': [{ folderId: ID; spaceId?: ID; index: number }, void]
  /** Undo a Space delete (toast "Undo" or ⌘Z while the toast shows). */
  'space:restore': [{ spaceId: ID }, void]
  /** Undo removing a site from the right panel (the toast's Undo). */
  'panel:restore': [{ panelId: ID }, void]
  /** Quick Search: enter the temporary Space (or leave it, back to the previous Space). */
  'space:toggleQuick': [void, void]
  'tab:pin': [{ tabId: ID }, void]
  // Favorites (Arc-style tiles; the list itself is `favorites` in the snapshot).
  /** Add from an open tab (it becomes the favorite's tab) or a URL. `favoriteId` is null when refused (private Space, non-web page). */
  'favorites:add': [{ tabId?: ID; url?: string; title?: string; index?: number }, { favoriteId: ID | null }]
  'favorites:remove': [{ id: ID }, void]
  'favorites:move': [{ id: ID; index: number }, void]
  /** Focus the favorite's tab (moved into the current Space), or open its home URL in a new tab. */
  'favorites:open': [{ id: ID }, void]
  /** "Back to <domain>": the favorite's tab goes back to its home URL. */
  'favorites:reset': [{ id: ID }, void]
  /** Put the Favorite's tab in split view beside the current tab. */
  'favorites:split': [{ id: ID }, void]
  /** The tile's play / pause button: toggle the favorite's tab's media (the tab stays in the background). */
  'favorites:media': [{ id: ID }, void]
  'tab:unpin': [{ tabId: ID }, void]
  'tab:returnHome': [{ tabId: ID }, void]
  'tab:mute': [{ tabId: ID; muted: boolean }, void]
  'space:create': [{ name: string; color: string; icon?: string; private?: boolean; profileId?: ID; activate?: boolean }, void]
  'space:update': [{ spaceId: ID; name?: string; color?: string; icon?: string | null }, void]
  'space:delete': [{ spaceId: ID }, void]
  'space:activate': [{ spaceId: ID }, void]
  /** A swipe toward this Space started: give its active tab a live (hidden) view so it is ready on arrival. */
  'space:prewarm': [{ spaceId: ID }, void]
  'space:reorder': [{ spaceIds: ID[] }, void]
  'archive:restore': [{ ids: ID[] }, void]
  'toast:dismiss': [{ id: string }, void]
  'edge:hold': [{ side: 'left' | 'right'; reason: string; on: boolean }, void]
  'edge:pointer': [{ side: 'left' | 'right'; inside: boolean }, void]
  'edge:setWidth': [{ side: 'left' | 'right'; width: number }, void]
  'split:open': [{ tabId?: ID }, void]
  'split:swap': [{ a?: ID; b?: ID }, void]
  'split:close': [{ tabId?: ID }, void]
  'split:resize': [{ gutter: number; delta: number; axis?: 'col' | 'row' }, void]
  /** Save a tab's page to Read Later (right panel). */
  'readLater:save': [{ tabId: ID }, void]
  // ── Find in page (⌘F bar) ──
  /** Search the active tab: a new query (findNext false) or the next / previous match. Empty text clears. */
  'find:query': [{ text: string; forward: boolean; findNext: boolean }, void]
  'find:close': [void, void]
  // ── Built-in passwords ──
  /** The overlay card: fill with this account / answer "Save password?" / close / open Settings → Passwords. */
  'autofill:pick': [{ id: string }, void]
  'autofill:answer': [{ decision: 'save' | 'never' | 'dismiss' }, void]
  'autofill:close': [void, void]
  'autofill:manage': [void, void]
  /** Settings → Passwords (usernames and sites only; a password leaves main only through reveal). */
  'passwords:list': [void, PasswordsListing]
  /** Asks for Touch ID first (macOS); null if refused. */
  'passwords:reveal': [{ id: string }, string | null]
  /** Touch ID, then copies to the clipboard (cleared after a minute if unchanged). */
  'passwords:copy': [{ id: string }, boolean]
  'passwords:add': [{ url: string; username: string; password: string }, { ok: boolean; error?: string }]
  'passwords:update': [{ id: string; username?: string; password?: string }, boolean]
  'passwords:remove': [{ id: string }, void]
  'passwords:never': [{ origin: string; on: boolean }, void]
  'passwords:sources': [void, GoogleImportSource[]]
  'passwords:importBrowser': [{ browser: GoogleImportBrowser; sourceProfile: string }, PasswordImportResult]
  /** Pick a CSV export; `trash` moves the file to the Trash after a successful import. */
  'passwords:importCsv': [{ trash: boolean }, PasswordImportResult | null]
  /** Show a native context menu at the pointer; resolves with the picked item's path ([i] or [i, j]) or null. */
  'menu:popup': [{ items: MenuSpec[] }, number[] | null]
  'drag:page': [{ point: { tabId: ID; x: number; y: number } | null }, void]
  'drag:drop': [{ tabId: ID; x: number; y: number }, void]
  // ── Settings page (Phase 2.9) ──
  'settings:set': [{ patch: DeepPartial<Settings> }, Settings]
  /** Reset one setting by dot path (e.g. "appearance.radius", "shortcuts.tab.new"), or everything when omitted. */
  'settings:reset': [{ path?: string }, Settings]
  'settings:export': [void, string]
  'settings:import': [{ json: string }, { ok: boolean; error?: string }]
  'settings:open': [void, void]
  // ── Extensions (Phase 7) ── (main side: src/main/extensions/api.ts)
  /** Installed extensions for a profile (default: the active Space's profile). */
  'extensions:list': [{ profileId?: ID }, ExtensionInfo[]]
  /** Resolve a Chrome Web Store link or id into a permission card preview (downloads + reads the manifest; installs nothing). */
  'extensions:installPreview': [{ input: string; profileId?: ID }, { ok: true; preview: InstallPreview } | { ok: false; error: string }]
  'extensions:install': [{ id: string; profileId?: ID }, { ok: boolean; error?: string }]
  'extensions:uninstall': [{ id: string; profileId?: ID }, void]
  'extensions:setEnabled': [{ id: string; profileId?: ID; enabled: boolean }, void]
  'extensions:setPinned': [{ id: string; profileId?: ID; pinned: boolean }, { ok: boolean; error?: string }]
  'extensions:setSpaces': [{ id: string; profileId?: ID; spaces: 'all' | ID[] }, { ok: boolean; error?: string }]
  'extensions:pinToSpace': [{ id: string; spaceId: ID; pinned: boolean }, void]
  /** Open the default password manager (settings.extensions.passwordManagerId) for the active tab. */
  'extensions:openPasswordManager': [void, { ok: boolean; error?: string }]
  'extensions:setAllowPrivate': [{ id: string; profileId?: ID; allow: boolean }, void]
  'extensions:checkUpdates': [void, { updated: number }]
  /** Toolbar/menu click: open the action popup (or fire chrome.action.onClicked) for the active tab. */
  'extensions:activate': [{ id: string; anchor: Rect }, void]
  /** Open the extensions popover (sidebar header icon). */
  'extensions:openMenu': [{ anchor: Rect }, void]
  /** The ⋯ by the address: the page tools card under it. */
  'pagetools:open': [{ anchor: Rect }, void]
  /** The active page's zoom (percent) for the card. */
  'pagetools:zoom': [void, number]
  /** The card closed (Esc, click-away, an action). */
  'pagetools:close': [void, void]
  'extensions:respondPermission': [{ requestId: string; allow: boolean }, void]
  'profiles:list': [void, Profile[]]
  // ── Profiles management (Phase 7, Arc-style) ──
  'profiles:create': [{ name: string; color?: string }, Profile]
  'profiles:update': [{ id: ID; name?: string; color?: string }, void]
  /** Refused while any Space uses the profile (and for Personal). `eraseData` also wipes its cookies/storage; default keep. */
  'profiles:delete': [{ id: ID; eraseData?: boolean }, void]
  /** Point a Space at a profile; its tabs reload in the new session. */
  'space:setProfile': [{ spaceId: ID; profileId: ID }, void]
  /** Incognito switch for an existing Space (in-memory session, nothing saved; off returns it to its profile). Tabs reload. */
  'space:setPrivate': [{ spaceId: ID; private: boolean }, void]
  // ── Themes (Phase 5) ──
  /** The current visual settings as a theme JSON file. */
  'theme:export': [{ name: string }, string]
  /** Validate a theme JSON file and apply it (only theme-owned settings change). */
  'theme:import': [{ json: string }, { ok: boolean; error?: string; name?: string }]
  /** Put every theme-owned setting back to its default. */
  'theme:reset': [void, void]
  'data:clear': [{ history: boolean; cookies: boolean; cache: boolean; archive: boolean; range: 'hour' | 'day' | 'week' | 'all' }, void]
  'downloads:chooseDirectory': [void, string | null]
  // ── Live clippings (tab bar) ──
  'clip:open': [{ id: string }, void]
  'clip:refresh': [{ id: string }, void]
  'clip:remove': [{ id: string }, void]
  // ── Trail (lumen://trail) ──
  'trail:days': [void, TrailDay[]]
  'trail:day': [{ day: string }, TrailStep[]]
  'trail:open': [{ id: number }, void]
  /** Name a day so it is kept (null drops the name). */
  'trail:save': [{ day: string; name: string | null }, void]
  'trail:delete': [{ day: string }, void]
  // ── Downloads list (Phase 6) ──
  'downloads:list': [void, DownloadEntry[]]
  /** Open the file. Risky types (shared/downloads isRiskyFile) answer 'needs-confirm' until `confirmed` is true. */
  'downloads:open': [{ id: string; confirmed?: boolean }, 'opened' | 'needs-confirm' | 'missing' | 'failed']
  'downloads:show': [{ id: string }, void]
  'downloads:cancel': [{ id: string }, void]
  'downloads:retry': [{ id: string }, void]
  'downloads:remove': [{ id: string }, void]
  'downloads:clear': [void, void]
  'panels:list': [void, PanelDef[]]
  'panels:add': [{ url: string; title?: string }, void]
  'panels:rename': [{ id: ID; title: string }, void]
  'panels:remove': [{ id: ID }, void]
  'panels:reorder': [{ ids: ID[] }, void]
  /** Site-info popover data for a tab (default: active). */
  'siteinfo:get': [{ tabId?: ID }, SiteInfo]
  /** Turn blocking on/off for the tab's site (edits privacy.adblockExceptions) and reload the tab. */
  'siteinfo:setBlocking': [{ tabId?: ID; block: boolean }, SiteInfo]
  /** Open the site-info popover for the active tab in the overlay layer (sidebar button). */
  'siteinfo:open': [void, void]
  /** Open Settings on a category (e.g. 'privacy'). */
  'settings:openSection': [{ section: string }, void]
  'adblock:status': [void, { enabled: boolean; ready: boolean; error?: string; blockedTotal: number }]
  /** Remembered per-site permission decisions (persistent Spaces only). */
  'permissions:list': [void, SitePermission[]]
  /** Change a remembered decision (Settings). */
  'permissions:set': [{ origin: string; permission: PromptKind; decision: PermissionDecision }, void]
  'permissions:remove': [{ origin: string; permission: PromptKind }, void]
  'permissions:clear': [void, void]
  /** The user answered the overlay prompt. `sourceId` is the chosen screen/window for screen sharing. */
  'permission:respond': [{ requestId: string; decision: PermissionDecision; remember: boolean; sourceId?: string }, void]
  // ── ⌘T palette (Phase 3) ──
  'palette:index': [void, PaletteIndex]
  /** Run the chosen result. Main closes the palette and returns focus to the page. */
  'palette:execute': [{ action: PaletteAction }, void]
  /** Web suggestions for the configured engine (cancellable by seq; [] when off/unavailable). */
  'palette:suggest': [{ query: string; seq: number }, { seq: number; suggestions: string[] }]
  /** Deep history (FTS) beyond the pushed top-N index. */
  'palette:history': [{ query: string; seq: number }, { seq: number; entries: PaletteHistoryEntry[] }]
  /** Text inside the pages open in this window (never private Spaces). [] when off or the query is short. */
  'palette:content': [{ query: string; seq: number }, { seq: number; matches: PageContentMatch[] }]
  // ── sidebar extras (shown while tabs are only in the top bar) ──
  /** Headings of the active tab's page (h1–h3). [] for Lumen's own pages. */
  'page:outline': [void, OutlineItem[]]
  'page:outlineJump': [{ index: number }, void]
  /** Play / pause, next, previous for whatever is playing (a tab or a right-panel site); 'reveal' shows it. */
  'media:control': [{ action: 'toggle' | 'next' | 'previous' | 'reveal' }, void]
  /** Recently visited pages that are not open now ("Continue"). */
  'history:recent': [void, RecentPage[]]
  // ── Phase 4 ──
  /** Snooze until an epoch ms (the UI resolves "Later today", "Tomorrow"… with shared/snooze.ts). */
  'tab:snooze': [{ tabId: ID; until: number }, void]
  'tab:unsnooze': [{ tabId: ID }, void]
  'snoozed:list': [void, { id: ID; title: string; url: string; faviconUrl?: string; spaceId: ID; snoozedUntil: number }[]]
  'peek:open': [{ url: string; openerTabId?: ID }, void]
  'peek:close': [void, void]
  /** Promote the Peek page into a real tab (same WebContents, no reload). */
  'peek:expand': [{ target: 'tab' | 'split' }, void]
  'tab:back': [{ tabId?: string }, void]
  'tab:forward': [{ tabId?: string }, void]
  'tab:reload': [{ tabId?: string }, void]
  /** Certificate warning page: allow this host + certificate for this session and reload. */
  'tab:certProceed': [{ tabId?: string }, void]
  /** Error page "Go back": back if possible, else a blank page. */
  'tab:errorBack': [{ tabId?: string }, void]
  'tab:stop': [{ tabId?: string }, void]
  'overlay:close': [void, void]
  'overlay:painted': [{ seq: number }, void]
  /** The overlay finished its exit animation (transitionend) and may now be hidden. */
  'overlay:exited': [{ seq: number }, void]
  'command:run': [{ id: CommandId }, void]
  'clipboard:writeText': [{ text: string }, void]
  'window:control': [{ action: 'minimize' | 'maximize' | 'close' }, void]
  // ── First-run onboarding + Chrome import (Phase 6) ──
  'onboarding:info': [void, OnboardingInfo]
  /** Import bookmarks/history from an installed Chromium-based browser (Vivaldi, Chrome, Brave, Edge). */
  'onboarding:import': [{ browser: BrowserId; profileId: string; bookmarks: boolean; history: boolean; includeTrash?: boolean }, ChromeImportResult]
  /** Packaged builds only; reports what the OS actually did. */
  'onboarding:setDefaultBrowser': [void, DefaultBrowserResult]
  /** Marks onboardingDone and closes the welcome tab. */
  'onboarding:finish': [void, void]
  // ── Import Google sign-in from Vivaldi / Chrome (per Lumen profile) ──
  'googleImport:sources': [void, GoogleImportSource[]]
  /** scope 'all': every site's sign-in cookies (GitHub, Outlook, school sites…), not only Google's. */
  'googleImport:run': [{ browser: GoogleImportBrowser; sourceProfile: string; lumenProfileId: ID; scope?: 'google' | 'all' }, GoogleImportResult]
  /** The block-page card's Import button: into the tab's Space's profile, then load the tab's destination. */
  'googleImport:forTab': [{ tabId: ID; browser: GoogleImportBrowser; toastId?: string }, GoogleImportResult]
}

/** Main → renderer push channels. */
export interface EventMap {
  'state:update': UiState
  /** Main asks the sidebar UI to open one of its editors (from a menu shortcut or command). */
  'sidebar:intent': { kind: 'newSpace' | 'newFolder' | 'editSpace' | 'renameTab' | 'renameFolder'; spaceId?: ID; tabId?: ID; folderId?: ID }
  'overlay:show': OverlayShowPayload
  'overlay:snapshot': OverlaySnapshot
  'overlay:hide': void
  /** Play the exit animation; reply with overlay:exited when it ends. */
  'overlay:exit': { seq: number }
  /** Reverse an exit in progress (from wherever it is). */
  'overlay:enter': { seq: number }
  /** Palette index changed (pushed to the overlay; the palette ranks locally). */
  'palette:index': PaletteIndex
  /** An extension list changed (install, toggle, pin, badge/icon/title updates). */
  'extensions:update': ExtensionsUpdate
  /** Runtime / install permission card to show in the overlay (null = none). */
  'extensions:permissionPrompt': ExtensionPermissionPrompt | null
  /** Where the extension popup card sits (window coordinates; null = closed). The overlay draws its frame behind the native view. */
  'extensions:popupFrame': Rect | null
  /** Page tools opened from the floating sidebar: the card's anchor and the sidebar's strip (window coords), or null. */
  'pagetools:inline': { anchor: Rect; strip: Rect } | null
  /** Download list changed (progress pushes are throttled in main). */
  'downloads:update': DownloadsPayload
  /** The permission prompt to show (null = none). */
  'permission:prompt': PermissionPromptPayload | null
  /** Two-finger swipe back/forward in flight: the page slid by `shift` px; the arrow sits in the uncovered strip. */
  /** Find bar: what to show (query to prefill; a refocus when ⌘F is pressed again) and match counts. */
  'find:state': { text: string; focus: number }
  'find:result': { active: number; total: number } | null
  /** The password card's content (overlay). */
  'autofill:card': AutofillCard
  'nav:swipe': { dir: 'back' | 'forward'; amount: number; rect: Rect; shift: number; armed: boolean } | null
}

export type InvokeChannel = keyof InvokeMap
export type EventChannel = keyof EventMap

export const INVOKE_CHANNELS: readonly InvokeChannel[] = [
  'state:get',
  'layout:setContentRect',
  'layout:setSidebar',
  'tab:navigate',
  'tab:create',
  'tab:activate',
  'tab:close',
  'tab:archive',
  'tab:lock',
  'tab:unlock',
  'tab:rename',
  'tab:indent',
  'tab:outdent',
  'tab:setCollapsed',
  'tab:moveToSpace',
  'inbox:open',
  'archive:list',
  'tab:move',
  'tab:pin',
  'favorites:add',
  'favorites:remove',
  'favorites:move',
  'favorites:media',
  'favorites:split',
  'favorites:open',
  'favorites:reset',
  'tab:unpin',
  'tab:returnHome',
  'tab:mute',
  'space:create',
  'space:update',
  'space:delete',
  'space:activate',
  'space:prewarm',
  'space:reorder',
  'tab:duplicate',
  'folder:create',
  'folder:setStyle',
  'folder:rename',
  'folder:setRules',
  'folder:fromSuggestion',
  'folder:setCollapsed',
  'folder:delete',
  'folder:move',
  'space:restore',
  'panel:restore',
  'space:toggleQuick',
  'extensions:setSpaces',
  'extensions:pinToSpace',
  'extensions:openPasswordManager',
  'archive:restore',
  'toast:dismiss',
  'edge:hold',
  'edge:pointer',
  'edge:setWidth',
  'split:open',
  'split:swap',
  'split:close',
  'split:resize',
  'menu:popup',
  'readLater:save',
  'find:query',
  'find:close',
  'autofill:pick',
  'autofill:answer',
  'autofill:close',
  'autofill:manage',
  'passwords:list',
  'passwords:reveal',
  'passwords:copy',
  'passwords:add',
  'passwords:update',
  'passwords:remove',
  'passwords:never',
  'passwords:sources',
  'passwords:importBrowser',
  'passwords:importCsv',
  'drag:page',
  'drag:drop',
  'settings:set',
  'settings:reset',
  'settings:export',
  'settings:import',
  'settings:open',
  'theme:export',
  'theme:import',
  'theme:reset',
  'data:clear',
  'downloads:chooseDirectory',
  'clip:open',
  'clip:refresh',
  'clip:remove',
  'trail:days',
  'trail:day',
  'trail:open',
  'trail:save',
  'trail:delete',
  'downloads:list',
  'downloads:open',
  'downloads:show',
  'downloads:cancel',
  'downloads:retry',
  'downloads:remove',
  'downloads:clear',
  'panels:list',
  'panels:add',
  'panels:rename',
  'panels:remove',
  'panels:reorder',
  'siteinfo:get',
  'siteinfo:setBlocking',
  'siteinfo:open',
  'settings:openSection',
  'adblock:status',
  'permissions:list',
  'permissions:set',
  'permissions:remove',
  'permissions:clear',
  'permission:respond',
  'palette:index',
  'palette:execute',
  'palette:suggest',
  'palette:history',
  'palette:content',
  'page:outline',
  'page:outlineJump',
  'media:control',
  'history:recent',
  'tab:snooze',
  'extensions:list',
  'extensions:installPreview',
  'extensions:install',
  'extensions:uninstall',
  'extensions:setEnabled',
  'extensions:setPinned',
  'extensions:setAllowPrivate',
  'extensions:checkUpdates',
  'extensions:activate',
  'extensions:openMenu',
  'pagetools:open',
  'pagetools:zoom',
  'pagetools:close',
  'extensions:respondPermission',
  'profiles:list',
  'profiles:create',
  'profiles:update',
  'profiles:delete',
  'space:setProfile',
  'space:setPrivate',
  'tab:unsnooze',
  'snoozed:list',
  'peek:open',
  'peek:close',
  'peek:expand',
  'tab:back',
  'tab:forward',
  'tab:reload',
  'tab:certProceed',
  'tab:errorBack',
  'tab:stop',
  'overlay:close',
  'overlay:painted',
  'overlay:exited',
  'command:run',
  'clipboard:writeText',
  'window:control',
  'onboarding:info',
  'onboarding:import',
  'onboarding:setDefaultBrowser',
  'onboarding:finish',
  'googleImport:sources',
  'googleImport:run',
  'googleImport:forTab',
]

export const EVENT_CHANNELS: readonly EventChannel[] = ['state:update', 'sidebar:intent', 'overlay:show', 'overlay:snapshot', 'overlay:hide', 'overlay:exit', 'overlay:enter', 'palette:index', 'downloads:update', 'permission:prompt', 'extensions:update', 'extensions:permissionPrompt', 'extensions:popupFrame', 'pagetools:inline', 'nav:swipe', 'autofill:card', 'find:state', 'find:result']

export interface BrowserAPI {
  platform: string
  invoke<C extends InvokeChannel>(
    channel: C,
    ...payload: InvokeMap[C][0] extends void ? [] : [InvokeMap[C][0]]
  ): Promise<InvokeMap[C][1]>
  on<C extends EventChannel>(channel: C, cb: (data: EventMap[C]) => void): () => void
}
