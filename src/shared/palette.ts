/**
 * ⌘T command palette — shared contract (Phase 3).
 *
 * Main builds a PaletteIndex (tabs across all Spaces, top history by frecency, archived tabs,
 * actions) and pushes it to the overlay renderer whenever it changes. The overlay ranks locally
 * with `rankPalette` on every keystroke (target < 16ms with 10k history rows), so local results
 * never wait on IPC or the network. Web suggestions and deep (FTS) history arrive asynchronously
 * and merge in; stale responses are dropped by `seq`.
 */
import type { CommandId } from './commands'
import type { ID } from './model'

export type PaletteSection = 'tabs' | 'content' | 'bookmarks' | 'history' | 'archived' | 'actions' | 'suggestions'
/** Display order (empty sections are hidden). */
export const PALETTE_SECTIONS: readonly PaletteSection[] = ['tabs', 'content', 'bookmarks', 'history', 'archived', 'actions', 'suggestions']

export type PaletteAction =
  | { kind: 'switchTab'; tabId: ID } // existing tab: switch to it (any Space) instead of duplicating
  | { kind: 'findInTab'; tabId: ID; text: string } // "In open pages": switch to the tab and find the text in it
  | { kind: 'open'; url: string } // open in a new tab in the current Space
  | { kind: 'go'; url: string } // top row for URL-like input
  | { kind: 'search'; query: string } // top row / suggestion: search the configured engine
  | { kind: 'restoreArchived'; id: ID }
  | { kind: 'command'; id: CommandId }
  | { kind: 'activateSpace'; spaceId: ID }
  | { kind: 'createSpace' }
  | { kind: 'setTheme'; theme: 'light' | 'dark' | 'system' }
  | { kind: 'saveScene'; name: string } // "scene <name>": save this Space's arrangement
  | { kind: 'openScene'; id: string }
  | { kind: 'deleteScene'; id: string }

export interface PaletteItem {
  /** Stable key within one result list. */
  key: string
  section: PaletteSection | 'top'
  title: string
  /** Secondary line: URL (display form), shortcut, or Space name. */
  subtitle?: string
  /** Matched range in `subtitle` [start, endExclusive), for "In open pages" excerpts. */
  subtitleMatch?: [number, number]
  faviconUrl?: string
  /** For tab results: which Space it lives in (shown as a small chip). */
  space?: { id: ID; name: string; color: string; icon?: string }
  /** Keyboard shortcut to show (accelerator string), for actions. */
  shortcut?: string
  /** Matched character ranges in `title` [start, endExclusive) for highlighting. */
  titleMatches?: [number, number][]
  score: number
  action: PaletteAction
}

export interface PaletteResults {
  query: string
  /** Always present: "Go to <url>" when the input looks like a URL, else "Search <engine> for …". */
  top: PaletteItem | null
  /** In PALETTE_SECTIONS order, empty sections omitted. */
  sections: { section: PaletteSection; items: PaletteItem[] }[]
}

// ── index pushed from main ──────────────────────────────────────────────────

export interface PaletteTabEntry {
  id: ID
  spaceId: ID
  title: string
  url: string
  faviconUrl?: string
  lastFocusedAt: number
  locked: boolean
}

export interface PaletteHistoryEntry {
  url: string
  title: string
  frecency: number
  lastVisitAt: number
  visitCount: number
}

export interface PaletteBookmarkEntry {
  id: ID
  title: string
  url: string
  /** Folder path for context ("Bookmarks bar / Physics"). */
  folder?: string
  addedAt: number
}

export interface PaletteArchivedEntry {
  id: ID
  spaceId: ID
  title: string
  url: string
  faviconUrl?: string
  archivedAt: number
}

export interface PaletteActionEntry {
  key: string
  title: string
  /** Extra words that should match ("dark mode", "appearance"…). */
  keywords: string[]
  shortcut?: string
  action: PaletteAction
}

export interface PaletteIndex {
  version: number
  activeSpaceId: ID
  spaces: { id: ID; name: string; color: string; icon?: string; kind?: 'normal' | 'inbox' | 'quick' }[]
  tabs: PaletteTabEntry[]
  /** Top N by frecency (N = 10_000). Deeper history comes from `palette:history` (FTS). */
  history: PaletteHistoryEntry[]
  archived: PaletteArchivedEntry[]
  /** Saved bookmarks (optional so older producers still type-check). */
  bookmarks?: PaletteBookmarkEntry[]
  actions: PaletteActionEntry[]
  /** Display name of the configured search engine, e.g. "Google". */
  engineName: string
  searchTemplate: string
}

export interface RankOptions {
  /** Max items per section (settings.palette.maxPerSection when added; default 5). */
  maxPerSection?: number
  includeArchived?: boolean
  now?: number
}

/** Max history rows kept in the pushed index. */
export const PALETTE_HISTORY_LIMIT = 10_000
