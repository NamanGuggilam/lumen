/**
 * Calendar Spaces: when an event on your calendar starts and a Space matches it, Lumen offers to switch to that
 * Space; the tab bar shows what is next. Pure helpers (matching, what is due, what is next, parsing the helper).
 */
export interface CalEvent {
  title: string
  /** Epoch ms. */
  start: number
  end: number
  /** Name of the calendar it is on ("School", "Work"). */
  calendar: string
}
export type CalendarRead = { state: 'ok'; events: CalEvent[] } | { state: 'denied' } | { state: 'unavailable' }

/** What the tab bar shows: the event under way or coming up, and the Space that matches it (if any). */
export interface UpNext {
  title: string
  start: number
  end: number
  spaceId?: string
  spaceName?: string
}

export interface CalSpace {
  id: string
  name: string
  kind?: 'normal' | 'inbox' | 'quick'
  private?: boolean
}

/** The helper's JSON, with anything malformed dropped. */
export function parseCalendarOutput(out: string): CalendarRead {
  let raw: unknown
  try {
    raw = JSON.parse(out)
  } catch {
    return { state: 'unavailable' }
  }
  const o = raw as { error?: unknown; events?: unknown }
  if (o && o.error === 'denied') return { state: 'denied' }
  if (!o || !Array.isArray(o.events)) return { state: 'unavailable' }
  const events: CalEvent[] = []
  for (const e of o.events as Record<string, unknown>[]) {
    if (!e || typeof e.title !== 'string' || typeof e.start !== 'number' || typeof e.end !== 'number' || !(e.end > e.start)) continue
    events.push({ title: e.title.slice(0, 200), start: e.start, end: e.end, calendar: typeof e.calendar === 'string' ? e.calendar.slice(0, 100) : '' })
  }
  return { state: 'ok', events: events.sort((a, b) => a.start - b.start) }
}

const words = (s: string): string[] => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
const hasRun = (hay: string[], needle: string[]): boolean => needle.length > 0 && hay.some((_, i) => needle.every((w, j) => hay[i + j] === w))

/**
 * The Space an event belongs to: one whose name appears as whole words in the event's title ("AP Physics C" and
 * the Space "Physics"), else in its calendar's name ("School"). The longest name wins. Inbox, Quick Search and
 * Incognito Spaces, and names shorter than three letters, never match.
 */
export function matchSpace<T extends CalSpace>(event: Pick<CalEvent, 'title' | 'calendar'>, spaces: readonly T[]): T | null {
  const usable = spaces.filter((s) => (s.kind ?? 'normal') === 'normal' && !s.private && s.name.trim().length >= 3)
  const best = (hay: string[]): T | null => usable.filter((s) => hasRun(hay, words(s.name))).sort((a, b) => b.name.length - a.name.length)[0] ?? null
  return best(words(event.title)) ?? best(words(event.calendar))
}

/** Event identity for "already offered". */
export const calEventKey = (e: Pick<CalEvent, 'title' | 'start'>): string => `${e.start}:${e.title}`

/**
 * The event to offer a switch for: one that starts within `leadMs` or started at most `graceMs` ago, matches a
 * Space other than the one you are in, and was not offered before.
 */
export function dueOffer<T extends CalSpace>(events: readonly CalEvent[], spaces: readonly T[], now: number, activeSpaceId: string | null, offered: ReadonlySet<string>, leadMs: number, graceMs: number): { event: CalEvent; space: T } | null {
  for (const event of events) {
    if (now < event.start - leadMs || now > event.start + graceMs || now >= event.end || offered.has(calEventKey(event))) continue
    const space = matchSpace(event, spaces)
    if (space && space.id !== activeSpaceId) return { event, space }
  }
  return null
}

/** What the bar shows: the event under way, else the next one starting within `horizonMs`. */
export function upNext(events: readonly CalEvent[], spaces: readonly CalSpace[], now: number, horizonMs: number): UpNext | null {
  const live = events.filter((e) => e.end > now && e.start <= now + horizonMs).sort((a, b) => a.start - b.start)
  const e = live.find((x) => x.start > now) && live.find((x) => x.start <= now && x.end - now < 5 * 60_000) ? live.find((x) => x.start > now)! : live[0]
  if (!e) return null
  const sp = matchSpace(e, spaces)
  return { title: e.title, start: e.start, end: e.end, ...(sp ? { spaceId: sp.id, spaceName: sp.name } : {}) }
}

/** "now", "in 12 min", "2:30 PM": how the bar says when. */
export function upNextWhen(n: Pick<UpNext, 'start'>, now: number, clock: (at: number) => string): string {
  const mins = Math.round((n.start - now) / 60_000)
  if (mins <= 0) return 'now'
  if (mins < 60) return `in ${mins} min`
  return clock(n.start)
}
