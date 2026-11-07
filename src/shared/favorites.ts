/**
 * Favorites (Arc-style): square favicon tiles at the top of the tab column, one set per profile (shared by every
 * Space using that profile). A favorite remembers its home URL; its tab (an ordinary tab carrying `favoriteId`)
 * lives in the tile, not in the Tabs list. Private Spaces have no profile, so no Favorites.
 */
import type { ID } from './model'

export interface Favorite {
  id: ID
  profileId: ID
  /** Home URL (http/https). */
  url: string
  title: string
  faviconUrl?: string
  order: number
}

/** What the renderer draws: the favorite plus live state of its tab. */
export interface FavoriteView extends Favorite {
  /** Its open tab (any Space of the profile), or null while it sleeps. */
  tabId: ID | null
  /** The tab has navigated away from the home URL: offer "Back to <domain>". */
  away: boolean
  audible: boolean
  loading: boolean
}

/** Max Favorites per profile (a sanity bound for the grid and for IPC payloads). */
export const MAX_FAVORITES = 60

/** Only http(s) pages can be favorites. */
export function isFavoritableUrl(url: string): boolean {
  try {
    const p = new URL(url).protocol
    return p === 'https:' || p === 'http:'
  } catch {
    return false
  }
}

const key = (u: string): string => {
  try {
    const p = new URL(u)
    return p.origin + (p.pathname.length > 1 ? p.pathname.replace(/\/+$/, '') : '')
  } catch {
    return u
  }
}

/** Same page (origin + path, ignoring a trailing slash, query and hash)? Used for dedupe and "away from home". */
export const sameFavoritePage = (a: string, b: string): boolean => key(a) === key(b)

/** True when a favorite's tab sits somewhere other than its home URL. */
export const favoriteAway = (homeUrl: string, tabUrl: string): boolean => !sameFavoritePage(homeUrl, tabUrl)

/** "github.com" from a URL (www. stripped); the raw string when it isn't parseable. */
export function homeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Domain shown in the URL pill and whether the page is secure (https). Null for pages without a host. */
export function urlPillInfo(url: string): { domain: string; secure: boolean } | null {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return { domain: homeDomain(url), secure: true }
    if (u.protocol === 'http:') return { domain: homeDomain(url), secure: false }
    if (u.protocol === 'lumen:') return { domain: u.hostname || 'lumen', secure: true }
    return null
  } catch {
    return null
  }
}
