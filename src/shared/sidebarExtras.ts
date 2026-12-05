/**
 * The sidebar's extra sections (shown while tabs are only in the top bar): Up next, Continue, Now playing, On this
 * page. Pure helpers: the page scripts, cleaning what comes back, and the wording.
 */

// ── On this page (outline) ──────────────────────────────────────────────────

export interface OutlineItem {
  /** 1–3 (h1–h3). */
  level: number
  text: string
  /** Position among the page's headings: what `outlineJumpScript` scrolls to. */
  index: number
}

export const OUTLINE_MAX_ITEMS = 60
export const OUTLINE_MAX_CHARS = 90
const HEADINGS = 'h1, h2, h3'

/** Run in the page's isolated world: the visible h1–h3 headings, in order. */
export function outlineScript(): string {
  return `(() => {
  const out = [];
  const all = document.querySelectorAll(${JSON.stringify(HEADINGS)});
  for (let i = 0; i < all.length && out.length < ${OUTLINE_MAX_ITEMS}; i++) {
    const h = all[i];
    const text = (h.innerText || '').replace(/\\s+/g, ' ').trim();
    if (!text || !h.getClientRects().length) continue;
    out.push({ level: Number(h.tagName[1]), text: text.slice(0, ${OUTLINE_MAX_CHARS}), index: i });
  }
  return out;
})()`
}

/** Run in the page's isolated world: scroll heading number `index` into view. */
export function outlineJumpScript(index: number): string {
  return `(() => { const h = document.querySelectorAll(${JSON.stringify(HEADINGS)})[${Math.max(0, Math.floor(index))}]; if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' }); return !!h })()`
}

/** Never trust what a page returns: keep well-formed items only. */
export function sanitizeOutline(raw: unknown): OutlineItem[] {
  if (!Array.isArray(raw)) return []
  const out: OutlineItem[] = []
  for (const r of raw as Partial<OutlineItem>[]) {
    if (!r || typeof r.text !== 'string' || typeof r.level !== 'number' || typeof r.index !== 'number') continue
    const text = r.text.replace(/\s+/g, ' ').trim().slice(0, OUTLINE_MAX_CHARS)
    if (!text || !Number.isInteger(r.index) || r.index < 0) continue
    out.push({ level: Math.min(3, Math.max(1, Math.round(r.level))), text, index: r.index })
    if (out.length >= OUTLINE_MAX_ITEMS) break
  }
  return out
}

// ── Up next (calendar) ──────────────────────────────────────────────────────

export interface CalendarEvent {
  title: string
  /** Epoch ms. */
  start: number
  end: number
  calendar: string
}

export type CalendarResult =
  | { state: 'off' } // not switched on
  | { state: 'ok'; events: CalendarEvent[] }
  | { state: 'denied' } // macOS calendar access refused
  | { state: 'unavailable' } // no helper (not macOS, or not built), or it failed

export const CALENDAR_MAX_EVENTS = 5

/** The helper's JSON → a result. Anything unexpected is "unavailable". */
export function parseCalendarOutput(text: string): CalendarResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { state: 'unavailable' }
  }
  const o = raw as { error?: unknown; events?: unknown } | null
  if (!o || typeof o !== 'object') return { state: 'unavailable' }
  if (o.error === 'denied') return { state: 'denied' }
  if (!Array.isArray(o.events)) return { state: 'unavailable' }
  const events: CalendarEvent[] = []
  for (const e of o.events as Partial<CalendarEvent>[]) {
    if (!e || typeof e.start !== 'number' || typeof e.end !== 'number' || !Number.isFinite(e.start) || !Number.isFinite(e.end)) continue
    events.push({ title: typeof e.title === 'string' && e.title.trim() ? e.title.trim().slice(0, 200) : 'Untitled event', start: e.start, end: e.end, calendar: typeof e.calendar === 'string' ? e.calendar.slice(0, 100) : '' })
    if (events.length >= CALENDAR_MAX_EVENTS) break
  }
  return { state: 'ok', events: events.sort((a, b) => a.start - b.start) }
}

/** "now", "in 25 min", "in 2 h 10 min", or a clock time (with "tomorrow" when it is not today). */
export function eventWhen(e: Pick<CalendarEvent, 'start' | 'end'>, now: number, clock: (t: number) => string = defaultClock): string {
  if (e.start <= now && now < e.end) return 'now'
  const min = Math.round((e.start - now) / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `in ${min} min`
  if (min < 4 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
  const sameDay = new Date(e.start).toDateString() === new Date(now).toDateString()
  return `${sameDay ? '' : 'tomorrow '}${clock(e.start)}`.trim()
}

function defaultClock(t: number): string {
  return new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

// ── Continue (recent pages) ─────────────────────────────────────────────────

export interface RecentPage {
  url: string
  title: string
}
export const RECENT_PAGES_MAX = 3

/** The most recent history pages that are not open right now, one per site path, newest first. */
export function recentPages(history: readonly { url: string; title: string }[], openUrls: readonly string[], max = RECENT_PAGES_MAX): RecentPage[] {
  const key = (u: string) => {
    try {
      const x = new URL(u)
      return x.origin + x.pathname.replace(/\/+$/, '')
    } catch {
      return u
    }
  }
  const open = new Set(openUrls.map(key))
  const seen = new Set<string>()
  const out: RecentPage[] = []
  for (const h of history) {
    if (!/^https?:/i.test(h.url)) continue
    const k = key(h.url)
    if (open.has(k) || seen.has(k)) continue
    seen.add(k)
    out.push({ url: h.url, title: h.title || h.url })
    if (out.length >= max) break
  }
  return out
}
