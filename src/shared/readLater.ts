/**
 * Read Later: pages saved to come back to, shown in the right panel's built-in "Read Later" panel.
 * Pure list helpers; the list itself lives in AppCore (persisted in the kv table under READ_LATER_KEY).
 */
export interface ReadLaterItem {
  id: string
  url: string
  title: string
  faviconUrl?: string
  addedAt: number
}

export const READ_LATER_KEY = 'read_later'
/** Oldest entries drop off past this. */
export const READ_LATER_LIMIT = 500
export const READ_LATER_PANEL_TITLE = 'Read Later'
/** Fixed id of the built-in Read Later panel (it is never stored with the user's panels). */
export const READ_LATER_PANEL_ID = 'read-later'

const savable = (url: string): boolean => /^https?:\/\//i.test(url)

/**
 * Save a page. New pages go at the END (owner: new items at the bottom). Saving a URL that is already in the
 * list refreshes its title/icon and leaves it where it is. Returns the same array when nothing can be saved.
 */
export function addReadLater(list: readonly ReadLaterItem[], page: { url: string; title?: string; faviconUrl?: string }, make: { id: string; now: number }): ReadLaterItem[] {
  const url = page.url.trim()
  if (!savable(url)) return list as ReadLaterItem[]
  const title = (page.title?.trim() || url).slice(0, 300)
  const i = list.findIndex((x) => x.url === url)
  if (i >= 0) {
    const next = list.slice()
    next[i] = { ...next[i]!, title, ...(page.faviconUrl ? { faviconUrl: page.faviconUrl } : {}) }
    return next
  }
  const item: ReadLaterItem = { id: make.id, url, title, addedAt: make.now, ...(page.faviconUrl ? { faviconUrl: page.faviconUrl } : {}) }
  return [...list, item].slice(-READ_LATER_LIMIT)
}

export function removeReadLater(list: readonly ReadLaterItem[], id: string): ReadLaterItem[] {
  return list.filter((x) => x.id !== id)
}

/** Repair whatever was stored (missing/corrupt -> []). */
export function sanitizeReadLater(raw: unknown): ReadLaterItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((x): x is ReadLaterItem => !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.url === 'string' && savable(x.url))
    .map((x) => ({ id: x.id, url: x.url, title: typeof x.title === 'string' && x.title ? x.title : x.url, addedAt: typeof x.addedAt === 'number' ? x.addedAt : 0, ...(typeof x.faviconUrl === 'string' ? { faviconUrl: x.faviconUrl } : {}) }))
    .slice(-READ_LATER_LIMIT)
}
