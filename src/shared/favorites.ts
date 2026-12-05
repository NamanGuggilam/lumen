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
  /** Unread count read from the tab's title ("(3) Inbox"); absent when there is none. */
  badge?: number
  /** What its tab is playing (Media Session), for the tooltip and the play / pause button on the tile. */
  media?: { title: string; artist?: string; playing: boolean }
}

/** Largest count shown on a tile; more reads "99+". */
export const FAVORITE_BADGE_MAX = 99

/**
 * The unread count a site puts in its title, or null. Recognised: a count at the very start, "(3) Inbox" or
 * "[3] Chat" (WhatsApp, Slack, YouTube, GitHub, X…), and Gmail's "Inbox (12) - you@example.com". A number in the middle
 * is taken only in that Gmail shape and only below 1000, so "Paper (2021) - Journal" is not a count.
 */
export function unreadFromTitle(title: string | undefined | null): number | null {
  if (!title) return null
  const t = title.trim()
  const lead = /^[([](\d{1,5})\+?[)\]]\s/.exec(t)
  if (lead) return Number(lead[1]) > 0 ? Number(lead[1]) : null
  const mid = /^[^()[\]]{1,24}\s\((\d{1,3})\)\s[-–—|]\s/.exec(t)
  if (mid) return Number(mid[1]) > 0 ? Number(mid[1]) : null
  return null
}

export function badgeText(n: number): string {
  return n > FAVORITE_BADGE_MAX ? `${FAVORITE_BADGE_MAX}+` : String(n)
}

/** Tooltip / accessible name of a tile: title, where it wandered, unread count, what is playing. */
export function favoriteLabel(fav: Pick<FavoriteView, 'title' | 'url' | 'away' | 'badge' | 'media'>): string {
  const parts = [fav.away ? `${fav.title} (away from ${homeDomain(fav.url)})` : fav.title]
  if (fav.badge) parts.push(`${badgeText(fav.badge)} unread`)
  if (fav.media?.title) parts.push(`${fav.media.playing ? 'Playing' : 'Paused'}: ${fav.media.artist ? `${fav.media.title} · ${fav.media.artist}` : fav.media.title}`)
  return parts.join(' · ')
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
