/**
 * Phase 2 data contract. Shared by storage (src/main/db), the pure model
 * (src/main/model), main integration, and the renderer. Change only with
 * coordination: every layer depends on these shapes.
 */
import type { Settings } from './settings'

export type ID = string

export interface Space {
  id: ID
  name: string
  color: string // '#rrggbb'
  icon?: string // emoji or built-in icon key
  order: number
  createdAt: number
  /** Electron session partition, e.g. 'persist:space-<id>'. Cookies/logins are separate per Space. */
  partition: string
}

export interface Folder {
  id: ID
  spaceId: ID
  name: string
  collapsed: boolean
  order: number
}

/** Persisted tab. */
export interface Tab {
  id: ID
  spaceId: ID
  /** Unpinned tabs may live in a folder; pinned tabs never do. */
  folderId: ID | null
  url: string
  title: string
  faviconUrl?: string
  pinned: boolean
  /** Pinned tabs remember their "home" URL. */
  pinnedUrl?: string
  /** Order within its container: the pinned grid, the loose list, or a folder. Dense 0..n-1. */
  order: number
  createdAt: number
  /** Epoch ms the tab last stopped being the focused tab (or was created). Drives auto-archive. */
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
}

export type TabView = Tab & TabRuntime

export interface ArchivedTab {
  id: ID
  spaceId: ID
  url: string
  title: string
  faviconUrl?: string
  archivedAt: number
  reason: 'auto' | 'manual'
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
}

export interface Toast {
  id: string
  kind: 'archived'
  text: string
  /** Archived tab ids that "Restore" brings back. */
  archivedIds: ID[]
}

/** Everything the renderer needs, pushed on `state:update`. */
export interface BrowserSnapshot {
  platform: string
  settings: Settings
  sidebar: { width: number; collapsed: boolean }
  spaces: Space[] // sorted by order
  folders: Folder[] // all spaces
  tabs: TabView[] // all spaces
  activeSpaceId: ID
  /** Active tab of the active Space, or null if the Space is empty. */
  activeTabId: ID | null
  toasts: Toast[]
}

/** First-run seed. Colours are the agreed defaults; users can edit/delete. */
export const SEED_SPACES: { name: string; color: string; icon: string }[] = [
  { name: 'Physics', color: '#6b7f99', icon: '⚛️' }, // slate blue
  { name: 'Apps', color: '#8a9a7b', icon: '🧩' }, // sage
  { name: 'School', color: '#b5735a', icon: '🎓' }, // clay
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
