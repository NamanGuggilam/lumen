/**
 * Data contract (Phase 2, extended in Phase 2.75 for the SigmaOS interaction model).
 * Phase 2. Shared by storage (src/main/db), the pure model
 * (src/main/model), main integration, and the renderer. Change only with
 * coordination: every layer depends on these shapes.
 */
import type { Settings } from './settings'
import type { LoadErrorInfo } from './netError'

export type ID = string

export interface Space {
  id: ID
  name: string
  color: string // '#rrggbb'
  icon?: string // `lucide:<name>` or absent (the rail draws a colour circle). Never an emoji.
  order: number
  createdAt: number
  /** Electron session partition, e.g. 'persist:space-<id>'. Cookies/logins are separate per Space. */
  partition: string
  /**
   * Profile (Phase 7) this Space uses; `partition` above is then the profile's partition. Absent for
   * private Spaces, which never use a profile.
   */
  profileId?: ID
  /**
   * 'normal' Spaces are user Spaces. 'inbox' is the single built-in Inbox where links opened from
   * other apps land; it is not listed with the Spaces, appears in the sidebar's bottom strip, and
   * can't be deleted. (Phase 2.75)
   */
  kind?: 'normal' | 'inbox' | 'quick'
  /** Private Space: in-memory partition (no 'persist:'), no history recorded. (Phase 2.75) */
  private?: boolean
}

/**
 * Folder in a Space's Tabs section (Sigma-style sidebar, settings v15). Folders share the Space's
 * top-level order with its loose tabs (`order` is dense across both); the tabs inside a folder
 * (`Tab.folderId`) have their own dense order. The member count is derivable from the snapshot.
 */
export interface Folder {
  id: ID
  spaceId: ID
  name: string
  collapsed: boolean
  order: number
  /** Smart folder: site rules (shared/smartFolders.ts). Loose tabs in this Space that open a matching page move in. */
  rules?: string[]
  /**
   * A tab group: a temporary grouping made while working. It behaves like a folder (members, order, collapse), but
   * it is not listed among the saved folders of the sidebar when tabs are in the top bar; "Save as folder" clears it.
   */
  group?: boolean
  /** Colour of the group's chip and of its tabs' underline in the top tab bar (a hex from SPACE_PALETTE). */
  color?: string
}

/** Name of the temporary Quick Search Space. */
export const QUICK_SEARCH_NAME = 'Quick Search'

/** Name of a folder created without one (the sidebar then starts renaming it). */
export const DEFAULT_FOLDER_NAME = 'New Folder'

/** Persisted tab. */
export interface Tab {
  id: ID
  spaceId: ID
  /**
   * Folder (Sigma-style sidebar, settings v15): loose top-level tabs only (never locked, never a
   * subpage; a parent's subpages follow it). null = not in a folder.
   */
  folderId: ID | null
  /**
   * Subpage parent (Phase 2.75). Unlocked tabs only; max depth 2 (a child's parent has no parent).
   * Children are ordered among their siblings; collapsing is per parent (`collapsed`).
   */
  parentId: ID | null
  /** Parent rows: children hidden in the sidebar. */
  collapsed?: boolean
  /** User rename (double-click). Displayed instead of `title` when set. */
  customTitle?: string
  /**
   * Snoozed until this epoch ms (Phase 4). Snoozed tabs are hidden from the sidebar tree, never
   * loaded, and come back at the top of their Space when the time passes.
   */
  snoozedUntil?: number
  /**
   * Set on the one tab that belongs to a Favorite (Arc-style): it lives in the Favorites tile, never in the
   * Tabs list, can't be locked/foldered/nested/snoozed, and "Done" only puts it to sleep.
   */
  favoriteId?: ID
  url: string
  title: string
  faviconUrl?: string
  /**
   * LOCKED (Phase 2.75: "pinned" and "locked" are one concept; the field keeps its old name).
   * Locked tabs live in the top tile grid, can't be Done'd/closed, are never
   * suspended, and remember their home URL.
   */
  pinned: boolean
  /** Locked tabs remember their "home" URL. */
  pinnedUrl?: string
  /** Order within its container: the pinned grid, the loose list, or a folder. Dense 0..n-1. */
  order: number
  createdAt: number
  /** Epoch ms the tab last stopped being the focused tab (or was created). (Idle tabs are never archived automatically.) */
  lastFocusedAt: number
  zoom?: number
  /** Back/forward stack restored on relaunch. */
  navHistory?: { entries: { url: string; title: string }[]; index: number }
}

/** Live-only state, never persisted. */
export interface TabRuntime {
  /** Has a WebContentsView (false = discarded / not yet loaded). */
  live: boolean
  loading: boolean
  progress: number
  audible: boolean
  muted: boolean
  canGoBack: boolean
  canGoForward: boolean
  crashed: boolean
  /** Main-frame load failure shown as an error page (native view hidden). Cleared on the next good navigation. */
  loadError?: LoadErrorInfo | null
  /** Zen is on and this address is resting: the chrome draws a calm card instead of the page (the blocked address). */
  zenBlocked?: string | null
  /** The page's declared language (`<html lang>`) when none of yours share it: the address pill offers Translate. */
  translateFrom?: string | null
}

/** The native view is hidden and the chrome draws a card instead (crash or load error). */
export const showsCard = (r: Pick<TabRuntime, 'crashed' | 'loadError' | 'zenBlocked'>): boolean => r.crashed || !!r.loadError || !!r.zenBlocked

export type TabView = Tab & TabRuntime

export interface ArchivedTab {
  id: ID
  spaceId: ID
  url: string
  title: string
  faviconUrl?: string
  archivedAt: number
  reason: 'auto' | 'manual'
  /** Phase 4: parent at archive time, so restoring puts a subpage back under it (if it still exists). */
  parentId?: ID | null
}

export interface HistoryEntry {
  id: number
  url: string
  title: string
  visitCount: number
  typedCount: number
  lastVisitAt: number
  frecency: number
}

export interface WindowSession {
  bounds: { x: number; y: number; width: number; height: number } | null
  activeSpaceId: ID | null
  /** Last active tab per Space. */
  activeTabBySpace: Record<ID, ID>
  sidebar: { width: number; collapsed: boolean }
  /** Epoch ms of the last clean shutdown or periodic heartbeat (for "count closed time" off). */
  lastSeenAt: number
  /** Phase 2.75: per-side sidebar state. Width/mode also mirrored in settings defaults. */
  edges?: { left: EdgeSideState; right: EdgeSideState }
  /** Phase 2.75: split layout per Space. */
  splits?: Record<ID, SplitLayout>
  /** Phase 2.75: right panel. */
  activePanelId?: ID | null
}

// ── Phase 2.75 additions ─────────────────────────────────────────────────────

export type EdgeSide = 'left' | 'right'
export type EdgeMode = 'auto' | 'pinned'

/** One window edge's sidebar. 'auto' = hidden until the cursor reaches the edge; 'pinned' = docked. */
export interface EdgeSideState {
  mode: EdgeMode
  width: number
}

/** What the renderer needs to draw an edge (snapshot). */
export interface EdgeView extends EdgeSideState {
  /** Currently on screen (always true when pinned; true while revealed when auto). */
  visible: boolean
  /** Revealed by hovering/peeking while in auto mode (floats over the page, no reflow). */
  floating: boolean
}

/** Split screen: 2–8 tabs of one Space side by side (two rows when they do not fit in one), each its own page card. */
export interface SplitLayout {
  spaceId: ID
  tabIds: ID[]
  /** Width fractions, one per tab; normalised within each row. */
  sizes: number[]
  /** Two-row layouts: the top row's share of the height (default 0.5). */
  rowSize?: number
}

export type MusicPreset = 'spotify' | 'youtube-music' | 'apple-music' | 'soundcloud' | 'custom'

/** A right-panel web panel (one shown at a time). Shared across all Spaces. */
export interface PanelDef {
  id: ID
  title: string
  url: string
  faviconUrl?: string
  order: number
  /** Built-in Music panels follow settings.panels.musicServices (one panel per service). 'readLater': the built-in
   *  Read Later list, drawn by the panel frame itself (no web view). */
  kind: 'music' | 'web' | 'readLater' | 'notes' | 'history'
  /** Which music service a Music panel shows (absent on old saved lists: assigned on load). */
  service?: MusicPreset
  /** Remembered size (Mini / Wide / Full). Unset: Music opens Wide, others Mini. */
  size?: 'mini' | 'wide' | 'full'
  /** Built-in web panel (Claude): added by Lumen at startup, never saved with the user's panels. */
  builtin?: boolean
  /** Set only for extension side panels: the profile session they run in. Never persisted. */
  partition?: string
}

/** Media Session state reported by a tab or panel (metadata + playback state only). */
export interface NowPlaying {
  source: { kind: 'tab' | 'panel'; id: ID }
  title: string
  artist?: string
  album?: string
  artworkUrl?: string
  playbackState: 'playing' | 'paused' | 'none'
}

export interface Toast {
  id: string
  /**
   * 'archived' → "· Restore"; 'locked' → "· Unlock" (tabId); 'snoozed' → "· Open" (tabId);
   * 'spaceDeleted' → "· Undo" (space:restore {spaceId}); 'panelRemoved' → "· Undo" (panel:restore {panelId});
   * 'googleImport' → Import / Not now; 'folderSuggest' → Create folder / Not now; 'calendarSpace' → Switch / Not now
   * (spaceId); 'info' → no action.
   * Dismissing a 'spaceDeleted' toast (toast:dismiss) purges the deleted Space for good.
   */
  kind: 'archived' | 'locked' | 'snoozed' | 'spaceDeleted' | 'panelRemoved' | 'info' | 'googleImport' | 'folderSuggest' | 'calendarSpace'
  text: string
  /** Archived tab ids that "Restore" brings back. */
  archivedIds: ID[]
  /** 'locked': the tab that "Unlock" unlocks. */
  tabId?: ID
  /** 'spaceDeleted': the Space that "Undo" restores. */
  spaceId?: ID
  /** 'panelRemoved': the right-panel site that "Undo" puts back. */
  panelId?: ID
  /** 'googleImport': offer to import Google sign-in from this browser into the tab's profile (buttons: Import / Not now). */
  googleImport?: { browser: 'vivaldi' | 'chrome'; name: string }
  /** 'folderSuggest': several loose tabs share this site; "Create folder" makes a smart folder for it. */
  folderSuggest?: { spaceId: ID; site: string }
}

/** Everything the renderer needs, pushed on `state:update`. */
export interface BrowserSnapshot {
  platform: string
  settings: Settings
  sidebar: { width: number; collapsed: boolean }
  spaces: Space[] // sorted by order
  /** Profiles (Phase 7): sessions Spaces can use. */
  profiles?: import('./profiles').Profile[]
  folders: Folder[] // all spaces
  /** Favorites of the active Space's profile (empty for private / Quick Search Spaces), in tile order. */
  favorites?: import('./favorites').FavoriteView[]
  /** Zen is on (the shared switch): the tab bar clears down to the tab you are on and shows a Zen marker. */
  zen?: boolean
  /** Task Zen: the task's name (the marker and the resting card show it). Tabs parked for it are not in `tabs`. */
  zenTask?: string | null
  /** Zen: when the session began and (a timed one) when it ends, epoch ms. The marker shows the minutes. */
  zenClock?: { since: number; until: number | null } | null
  /** Live clippings shown at the end of the tab bar. */
  clippings?: import('./clippings').Clipping[]
  /** Calendar Spaces: the event under way or coming up, for the end of the tab bar (absent when off or nothing soon). */
  upNext?: import('./calendarSpaces').UpNext | null
  tabs: TabView[] // all spaces
  activeSpaceId: ID
  /**
   * Space rail geometry. `width` is SPACE_RAIL_PX. The docked sidebar is rail + tab column
   * (edges[side].width is the tab column only). `keptVisible`: auto-hide mode with
   * settings.sidebar.keepRailVisible: the chrome renderer draws the rail in the strip beside the page
   * card while the tab column is hidden (the floating tab column then opens next to it).
   * Not kept and not docked: the floating sidebar contains the rail itself.
   */
  rail?: { width: number; keptVisible: boolean }
  /** Active tab of the active Space, or null if the Space is empty. */
  activeTabId: ID | null
  /** Each Space's remembered active tab (the swipe preview of a neighbouring Space highlights the right row). */
  activeTabBySpace?: Record<ID, ID>
  toasts: Toast[]
  // Phase 2.75
  edges: { left: EdgeView; right: EdgeView }
  panels: PanelDef[]
  activePanelId: ID | null
  nowPlaying: NowPlaying | null
  /** Split of the active Space while one of its tabs is active, else null. */
  split: SplitLayout | null
  /** Phase 4: a link preview floating over the page (null when closed). */
  /** Peek (floating link preview). Rects are window coordinates (= overlay coordinates). */
  peek?: {
    url: string
    title: string
    faviconUrl: string | null
    domain: string
    openerTabId: ID
    phase: 'open' | 'closing'
    cardRect: { x: number; y: number; width: number; height: number } | null
    barRect: { x: number; y: number; width: number; height: number } | null
  } | null
  /** Window-coordinate rects of the visible split panes (page views sit 1px inside the card frames). */
  splitPanes?: { id: ID; index: number; row: number; rect: { x: number; y: number; width: number; height: number } }[]
  focusMode: boolean
}

/** First-run seed. Colours are the agreed defaults; users can edit/delete. */
export const SEED_SPACES: { name: string; color: string; icon: string }[] = [
  { name: 'Physics', color: '#6b7f99', icon: 'lucide:atom' }, // slate blue
  { name: 'Apps', color: '#8a9a7b', icon: 'lucide:puzzle' }, // sage
  { name: 'School', color: '#b5735a', icon: 'lucide:graduation-cap' }, // clay
]

/** Muted, earthy swatches for the Space colour picker (custom hex also allowed). */
export const SPACE_PALETTE = [
  '#8a9a7b', // sage
  '#b5735a', // clay
  '#6b7f99', // slate blue
  '#c2a878', // sand
  '#b9848c', // dusty rose
  '#8a6a8c', // plum
  '#6f7a4a', // moss
  '#3f4756', // ink
]
