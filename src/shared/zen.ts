/**
 * Zen: one switch for the whole Mac (it lives in the Ledge dock app; Lumen can flip it too). While it is on,
 * Lumen goes calm (sidebars and tab bar clutter away) and distracting sites rest: Lumen shows its own card instead
 * of the page, and what they were playing is paused and muted. Pure helpers here.
 *
 * The shared state: ~/Library/Application Support/Zen/state.json holds {"on": bool, "since": epoch ms} (a missing
 * or unreadable file means off), and the distributed notification below is posted whenever it changes.
 */
export const ZEN_DIR = 'Zen'
export const ZEN_FILE = 'state.json'
export const ZEN_NOTIFICATION = 'com.naman.zen.changed'

export const ZEN_DEFAULT_SITES = ['crunchyroll.com', 'netflix.com', 'hulu.com', 'disneyplus.com', 'max.com', 'primevideo.com', 'twitch.tv', 'tiktok.com', 'instagram.com', 'x.com', 'twitter.com', 'facebook.com', 'reddit.com', 'youtube.com']
/** Never rested even though a listed site covers them (music stays on). */
export const ZEN_DEFAULT_EXCEPTIONS = ['music.youtube.com']

export interface ZenState {
  on: boolean
  /** Epoch ms it was last switched. */
  since: number
}

/** The state file's text. Anything missing or malformed is off. */
export function parseZenState(text: string | null | undefined): ZenState {
  if (!text) return { on: false, since: 0 }
  try {
    const o = JSON.parse(text) as { on?: unknown; since?: unknown }
    return { on: o?.on === true, since: typeof o?.since === 'number' && Number.isFinite(o.since) ? o.since : 0 }
  } catch {
    return { on: false, since: 0 }
  }
}

export function zenStateText(on: boolean, now: number): string {
  return JSON.stringify({ on, since: now })
}

/** "https://www.Netflix.com/browse" or "netflix.com" → "netflix.com". */
export function zenHost(entry: string): string {
  const s = entry.trim().toLowerCase()
  if (!s) return ''
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const covers = (host: string, site: string): boolean => !!site && (host === site || host.endsWith('.' + site))

/**
 * Does this address rest while Zen is on? Web pages only. A listed site covers its subdomains; an exception (and
 * its subdomains) is never rested.
 */
export function zenBlocks(url: string, sites: readonly string[], exceptions: readonly string[] = ZEN_DEFAULT_EXCEPTIONS): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  if (exceptions.some((e) => covers(host, zenHost(e)))) return false
  return sites.some((s) => covers(host, zenHost(s)))
}
