import type { Folder, Space, Tab, TabView } from '../../../../shared/model'
import { displayUrl } from '../../../../shared/url'

export const TOAST_MS = 8000
export const CLICK_DELAY_MS = 250
/** Sidebar width (px) from which the pinned grid uses 4 columns instead of 3. */
export const WIDE_SIDEBAR = 300

export const byOrder = <T extends { order: number }>(xs: T[]): T[] => [...xs].sort((a, b) => a.order - b.order)

export interface SpaceView {
  pinned: TabView[]
  loose: TabView[]
  folders: { folder: Folder; tabs: TabView[] }[]
}

export function buildSpaceView(data: { tabs: TabView[]; folders: Folder[] }, spaceId: string): SpaceView {
  const tabs = data.tabs.filter((t) => t.spaceId === spaceId)
  return {
    pinned: byOrder(tabs.filter((t) => t.pinned)),
    loose: byOrder(tabs.filter((t) => !t.pinned && !t.folderId)),
    folders: byOrder(data.folders.filter((f) => f.spaceId === spaceId)).map((folder) => ({
      folder,
      tabs: byOrder(tabs.filter((t) => !t.pinned && t.folderId === folder.id)),
    })),
  }
}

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
