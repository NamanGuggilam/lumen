/**
 * Zen: one switch for the whole Mac (it lives in the Ledge dock app; Lumen can flip it too). Pure helpers here.
 *
 * Plain Zen: Lumen goes calm (sidebars and tab bar clutter away) and distracting sites rest: Lumen shows its own
 * card instead of the page, and what they were playing is paused and muted.
 *
 * Task Zen (the state names a task, "ACT prep"): only the tabs that belong to the task stay; every other tab is
 * parked (out of the bar and the sidebar, not closed) until Zen ends. Pages may open only on the sites of the kept
 * tabs, on the sites suggested for the task, and on the search engine; anything else shows the card.
 *
 * The shared state (contract v3; Ledge, NotchPad and Lumen can each write it): ~/Library/Application
 * Support/DeskZen/state.json holds {"on": bool, "since": epoch ms, "task"?: string, "until"?: epoch ms (a timed
 * session; Ledge and NotchPad end it), "allow"?: [bare domains], "music"?: bool}. Beside it, pulls.jsonl gets one
 * line per distraction turned back while Zen is on ({"t": epoch ms, "app": "Lumen", "what": "youtube.com"});
 * NotchPad shows the count when Zen ends. A missing or
 * unreadable file means off. The distributed notification below is posted whenever it changes (also mid-session,
 * when "allow" is filled in a few seconds after the start): re-read the file each time.
 */
export const ZEN_DIR = 'DeskZen'
export const ZEN_FILE = 'state.json'
export const ZEN_PULLS_FILE = 'pulls.jsonl'
export const ZEN_NOTIFICATION = 'com.naman.zen.changed'

export const ZEN_DEFAULT_SITES = ['crunchyroll.com', 'netflix.com', 'hulu.com', 'disneyplus.com', 'max.com', 'primevideo.com', 'twitch.tv', 'tiktok.com', 'instagram.com', 'x.com', 'twitter.com', 'facebook.com', 'reddit.com', 'youtube.com']
/** Never rested even though a listed site covers them (music stays on). */
export const ZEN_DEFAULT_EXCEPTIONS = ['music.youtube.com']

export interface ZenState {
  on: boolean
  /** Epoch ms it was last switched. */
  since: number
  /** Task Zen: what you are working on. Absent: plain Zen. */
  task?: string
  /** Task Zen: sites suggested for the task (bare domains; subdomains count). */
  allow?: string[]
  /** Start your music when Zen turns on. */
  music?: boolean
  /** A timed session: when it ends (epoch ms). */
  until?: number
}

/** One line of the shared log: a distraction was turned back. */
export function zenPullLine(now: number, what: string): string {
  return JSON.stringify({ t: now, app: 'Lumen', what: what.slice(0, 120) }) + '\n'
}

/** The session's clock for the marker: minutes left in a timed session ("31 min left"), else minutes in ("12 min"). */
export function zenClock(since: number, until: number | null | undefined, now: number): string {
  if (until && until > 0) return `${Math.max(0, Math.ceil((until - now) / 60_000))} min left`
  const minutes = since > 0 ? Math.floor((now - since) / 60_000) : 0
  return minutes >= 1 ? `${minutes} min` : '' // nothing to say in the first minute
}

export const MAX_ZEN_TASK = 80
export const MAX_ZEN_ALLOW = 50

/** The state file's text. Anything missing or malformed is off; malformed optional parts are dropped. */
export function parseZenState(text: string | null | undefined): ZenState {
  if (!text) return { on: false, since: 0 }
  try {
    const o = JSON.parse(text) as { on?: unknown; since?: unknown; task?: unknown; allow?: unknown; music?: unknown; until?: unknown }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { on: false, since: 0 }
    const task = typeof o.task === 'string' ? o.task.replace(/\s+/g, ' ').trim().slice(0, MAX_ZEN_TASK) : ''
    const allow = Array.isArray(o.allow) ? [...new Set(o.allow.filter((a): a is string => typeof a === 'string').map(zenHost).filter(Boolean))].slice(0, MAX_ZEN_ALLOW) : []
    return {
      on: o.on === true,
      since: typeof o.since === 'number' && Number.isFinite(o.since) ? o.since : 0,
      ...(task ? { task } : {}),
      ...(allow.length ? { allow } : {}),
      ...(o.music === true ? { music: true } : {}),
      ...(o.on === true && typeof o.until === 'number' && Number.isFinite(o.until) && o.until > 0 ? { until: o.until } : {}),
    }
  } catch {
    return { on: false, since: 0 }
  }
}

/** What Lumen's own Zen command writes: on or off, never a task (turning Zen off clears the task). */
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

// ── Task Zen ───────────────────────────────────────────────────────────────

/** Second-level suffixes under which the site is three labels long ("bbc.co.uk"). */
const TWO_PART_SUFFIX = /\.(co|com|org|net|ac|gov|edu)\.[a-z]{2}$/

/** The site a host belongs to: "app.wiley.com" → "wiley.com". An IP address or a one-word host is its own site. */
export function zenSite(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, '')
  if (/^[\d.]+$/.test(h) || h.includes(':')) return h
  const labels = h.split('.')
  const keep = TWO_PART_SUFFIX.test(h) ? 3 : 2
  return labels.length <= keep ? h : labels.slice(-keep).join('.')
}

/** The words of a task that are used for matching: three letters or more, lower case. */
export function zenTaskWords(task: string): string[] {
  return [...new Set((task.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3))]
}

const tokens = (s: string): Set<string> => new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? [])
const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.hostname.toLowerCase().replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/**
 * Does a tab belong to the task by its words? A whole word of the task in the title or the address: "ACT prep"
 * keeps "Wiley ACT Prep" and ".../act-prep/", and does not keep "Activity" or "react.dev".
 */
export function zenTabMatches(tab: { title: string; url: string }, words: readonly string[]): boolean {
  if (!words.length) return false
  let address = tab.url
  try {
    address = decodeURIComponent(tab.url)
  } catch {
    /* keep it as written */
  }
  const have = new Set([...tokens(tab.title), ...tokens(address)])
  return words.some((w) => have.has(w))
}

export interface ZenPlan {
  /** Tabs that stay. Every other tab given is parked. */
  keep: Set<string>
  /** Sites pages may open on (the kept tabs' sites and the suggested ones). */
  sites: string[]
}

/**
 * Which tabs stay for a task, and which sites are open to it. A tab stays when a word of the task is in its title
 * or address, or it is on a suggested site. If none does, the tab you were on stays. Then every tab on a kept
 * tab's site stays too (it would be allowed to open there anyway).
 */
export function zenTaskPlan(tabs: readonly { id: string; title: string; url: string }[], task: string, allow: readonly string[], activeId: string | null): ZenPlan {
  const words = zenTaskWords(task)
  const allowed = allow.map(zenHost).filter(Boolean)
  const keep = new Set<string>()
  for (const t of tabs) {
    const host = hostOf(t.url)
    if (zenTabMatches(t, words) || (host !== null && allowed.some((a) => covers(host, a)))) keep.add(t.id)
  }
  if (!keep.size && activeId && tabs.some((t) => t.id === activeId)) keep.add(activeId)
  const sites = new Set(allowed)
  for (const t of tabs) {
    const host = keep.has(t.id) ? hostOf(t.url) : null
    if (host !== null) sites.add(zenSite(host))
  }
  for (const t of tabs) {
    const host = hostOf(t.url)
    if (host !== null && [...sites].some((s) => covers(host, s))) keep.add(t.id)
  }
  return { keep, sites: [...sites] }
}

/**
 * May this address open during a task? Web pages on an open site (subdomains count) or on the search engine's own
 * host (so searching works; a result that leads elsewhere is stopped when it gets there). Addresses that are not
 * web pages (Lumen's own pages, blank pages) are not Zen's business.
 */
export function zenTaskAllows(url: string, sites: readonly string[], searchTemplate: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return true
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return true
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  if (sites.some((s) => covers(host, zenHost(s)))) return true
  const engine = zenHost(searchTemplate.replace('%s', 'x'))
  return !!engine && host === engine
}
