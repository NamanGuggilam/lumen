import type { Folder, Space, Tab, TabView } from '../../../../shared/model'
import { displayUrl } from '../../../../shared/url'

export const TOAST_MS = 8000
export const CLICK_DELAY_MS = 250
/** Debounce (ms) for the Archive filter input. */
export const ARCHIVE_FILTER_MS = 150
/** Sidebar width (px) from which the Locked grid uses 4 columns instead of 3. */
export const WIDE_SIDEBAR = 300

export const byOrder = <T extends { order: number }>(xs: T[]): T[] => [...xs].sort((a, b) => a.order - b.order)

export interface TreeNode {
  tab: TabView
  /** Subpages, in order (one level only). */
  children: TabView[]
}

/** A folder with its top-level tabs (each with its subpages). */
export interface FolderNode {
  folder: Folder
  nodes: TreeNode[]
  /** Every tab inside, subpages included ("Mail (3 tabs)"). */
  tabCount: number
}

/** One entry of the Tabs section: a loose tab (with subpages) or a folder. */
export type TopItem = { kind: 'tab'; node: TreeNode } | { kind: 'folder'; node: FolderNode }

export interface SpaceView {
  /** The locked tabs, in order. */
  locked: TabView[]
  /** The locked tabs with their (unlocked) subpages: the first rows of the list. */
  lockedNodes: TreeNode[]
  /** Top-level unlocked tabs that are not in a folder, with their subpages. */
  tree: TreeNode[]
  /** The Tabs section in order: loose tabs and folders merged by `order` (a folder wins a tie). */
  items: TopItem[]
}

/**
 * The one list for a Space: locked rows first (each may have subpages), then the Tabs section. A tab only counts
 * as a subpage when its parent is a top-level tab (locked or not) of the same Space; anything else (stale
 * parentId, depth > 2) is shown at the top level.
 * A tab whose folder is missing (or that is locked) is shown as a loose tab.
 */
export function buildSpaceView(data: { tabs: TabView[]; folders?: Folder[] }, spaceId: string): SpaceView {
  // Snoozed tabs are parked: never part of the tree (Phase 4).
  // A favorite's tab lives in its Favorites tile, never in the list.
  const tabs = data.tabs.filter((t) => t.spaceId === spaceId && t.snoozedUntil === undefined && !t.favoriteId)
  const folders = byOrder((data.folders ?? []).filter((f) => f.spaceId === spaceId))
  const folderIds = new Set(folders.map((f) => f.id))
  const locked = byOrder(tabs.filter((t) => t.pinned))
  const loose = tabs.filter((t) => !t.pinned)
  const tops = new Set([...locked.map((t) => t.id), ...loose.filter((t) => !t.parentId).map((t) => t.id)])
  const isChild = (t: TabView) => !!t.parentId && tops.has(t.parentId)
  const node = (tab: TabView): TreeNode => ({
    tab,
    children: byOrder(loose.filter((c) => isChild(c) && c.parentId === tab.id)),
  })
  const topTabs = loose.filter((t) => !isChild(t))
  const inFolder = (t: TabView) => !!t.folderId && folderIds.has(t.folderId)
  const lockedNodes = locked.map(node)
  const tree = byOrder(topTabs.filter((t) => !inFolder(t))).map(node)
  const folderNodes: FolderNode[] = folders.map((folder) => {
    const nodes = byOrder(topTabs.filter((t) => t.folderId === folder.id)).map(node)
    return { folder, nodes, tabCount: nodes.reduce((n, x) => n + 1 + x.children.length, 0) }
  })
  const items: TopItem[] = [
    ...folderNodes.map((node): TopItem & { order: number } => ({ kind: 'folder', node, order: node.folder.order })),
    ...tree.map((node): TopItem & { order: number } => ({ kind: 'tab', node, order: node.tab.order })),
  ]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _o, ...item }) => item as TopItem)
  return { locked, lockedNodes, tree, items }
}

/** Title the user sees: custom title, else the page title. */
export function displayTitle(tab: Pick<Tab, 'title' | 'url' | 'customTitle'>): string {
  return tab.customTitle?.trim() || tabLabel(tab)
}

/** Whether `tab` can become a subpage of the previous sibling in its container (indent). */
export function canIndent(view: SpaceView, tabId: string): boolean {
  const i = view.items.findIndex((x) => x.kind === 'tab' && x.node.tab.id === tabId)
  if (i >= 0) {
    const it = view.items[i]!
    return i > 0 && view.items[i - 1]!.kind === 'tab' && it.kind === 'tab' && it.node.children.length === 0
  }
  for (const it of view.items) {
    if (it.kind !== 'folder') continue
    const j = it.node.nodes.findIndex((n) => n.tab.id === tabId)
    if (j >= 0) return j > 0 && it.node.nodes[j]!.children.length === 0
  }
  return false
}

export const isSubpage = (view: SpaceView, tabId: string): boolean =>
  view.lockedNodes.some((n) => n.children.some((c) => c.id === tabId)) ||
  view.items.some((it) => (it.kind === 'tab' ? [it.node] : it.node.nodes).some((n) => n.children.some((c) => c.id === tabId)))

/** The folder holding a tab, if any. */
export const folderOfTab = (view: SpaceView, tabId: string): Folder | undefined =>
  view.items.find((it): it is Extract<TopItem, { kind: 'folder' }> => it.kind === 'folder' && it.node.nodes.some((n) => n.tab.id === tabId))?.node.folder

/** "3 tabs" / "1 tab". */
/** SigmaOS wording: "UARK (3 pages)". */
export const tabCountLabel = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`

/** Compact "5m" / "3h" / "2d" style age for the Archive list. */
export function relativeTime(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000))
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 14) return `${d}d ago`
  return `${Math.floor(d / 7)}w ago`
}

export const inboxSpace = (spaces: Space[]): Space | undefined => spaces.find((s) => s.kind === 'inbox')
/** Spaces listed in the Space rail (everything but the Inbox and Quick Search). */
export const normalSpaces = (spaces: Space[]): Space[] => spaces.filter((s) => s.kind !== 'inbox' && s.kind !== 'quick')
export const quickSpace = (spaces: Space[]): Space | undefined => spaces.find((s) => s.kind === 'quick')

export function pinnedColumns(sidebarWidth: number): 3 | 4 {
  return sidebarWidth >= WIDE_SIDEBAR ? 4 : 3
}

function homeKey(url: string): string {
  try {
    const u = new URL(url)
    return u.origin + u.pathname.replace(/\/+$/, '')
  } catch {
    return url
  }
}

export function isAwayFromHome(tab: Pick<Tab, 'pinned' | 'url' | 'pinnedUrl'>): boolean {
  if (!tab.pinned || !tab.pinnedUrl) return false
  return homeKey(tab.url) !== homeKey(tab.pinnedUrl)
}

/** Title, or a readable host/path while the tab hasn't loaded (its title is still the raw URL). */
export function tabLabel(tab: Pick<Tab, 'title' | 'url'>): string {
  const title = tab.title && tab.title !== tab.url ? tab.title : ''
  return title || prettyPath(tab.url) || displayUrl(tab.url) || 'New Tab'
}

/** Readable name from a URL's last path segment ("wiki/Kerr_metric" → "Kerr metric"), else null. */
export function prettyPath(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const seg = u.pathname.split('/').filter(Boolean).pop()
    if (!seg) return null
    const text = decodeURIComponent(seg).replace(/\.(html?|php|aspx?)$/i, '').replace(/[_+-]+/g, ' ').trim()
    // Skip ids/hashes: mostly digits or long unbroken tokens.
    if (text.length < 3 || /^[\d\s]+$/.test(text) || (!/\s/.test(text) && text.length > 24)) return null
    return text
  } catch {
    return null
  }
}

/** Known favicon, else the site's conventional /favicon.ico (unloaded tabs), else none. */
export function faviconFor(tab: Pick<Tab, 'faviconUrl' | 'url'>): string | undefined {
  if (tab.faviconUrl) return tab.faviconUrl
  try {
    const u = new URL(tab.url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? `${u.origin}/favicon.ico` : undefined
  } catch {
    return undefined
  }
}

export function spaceDirection(spaces: Pick<Space, 'id'>[], fromId: string, toId: string): 'next' | 'prev' {
  const a = spaces.findIndex((s) => s.id === fromId)
  const b = spaces.findIndex((s) => s.id === toId)
  return a >= 0 && b >= 0 && b < a ? 'prev' : 'next'
}

/** Space id `dir` steps from the active one, or null at the ends (no wrap). */
export function neighborSpaceId(spaces: Pick<Space, 'id'>[], activeId: string, dir: 1 | -1): string | null {
  const i = spaces.findIndex((s) => s.id === activeId)
  if (i < 0) return null
  return spaces[i + dir]?.id ?? null
}

export function moveId(ids: string[], id: string, delta: number): string[] {
  const i = ids.indexOf(id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= ids.length) return ids
  const out = [...ids]
  out.splice(i, 1)
  out.splice(j, 0, id)
  return out
}

export const isHexColor = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s)
