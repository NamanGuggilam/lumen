import { describe, expect, it } from 'vitest'
import { dueOffer, matchSpace, parseCalendarOutput, upNext, upNextWhen, type CalEvent } from '../../src/shared/calendarSpaces'

const MIN = 60_000
const spaces = [
  { id: 'p', name: 'Physics' },
  { id: 's', name: 'School' },
  { id: 'ap', name: 'AP Physics' },
  { id: 'i', name: 'Inbox', kind: 'inbox' as const },
  { id: 'x', name: 'Secret', private: true },
  { id: 'a', name: 'AI' },
]
const ev = (title: string, start: number, mins = 50, calendar = ''): CalEvent => ({ title, start, end: start + mins * MIN, calendar })

describe('calendar Spaces', () => {
  it('matches a Space by whole words in the title, then by the calendar name; the longest name wins', () => {
    expect(matchSpace(ev('AP Physics C: Mechanics', 0), spaces)?.id).toBe('ap')
    expect(matchSpace(ev('Physics lab', 0), spaces)?.id).toBe('p')
    expect(matchSpace(ev('Metaphysics reading', 0), spaces)).toBeNull()
    expect(matchSpace(ev('Calculus', 0, 50, 'School'), spaces)?.id).toBe('s')
    // Never Inbox, Incognito, or a name under three letters.
    expect(matchSpace(ev('Inbox zero', 0), spaces)).toBeNull()
    expect(matchSpace(ev('Secret santa', 0), spaces)).toBeNull()
    expect(matchSpace(ev('AI club', 0), spaces)).toBeNull()
  })
  it('offers once, from the lead time until ten minutes in, and not for the Space you are in', () => {
    const now = 1_000 * MIN
    const e = ev('Physics', now + MIN)
    const due = (at: number, active: string | null = 's', offered = new Set<string>()) => dueOffer([e], spaces, at, active, offered, MIN, 10 * MIN)?.space.id ?? null
    expect(due(now - MIN)).toBeNull() // too early
    expect(due(now)).toBe('p')
    expect(due(now + 10 * MIN)).toBe('p')
    expect(due(now + 12 * MIN)).toBeNull() // too late
    expect(due(now, 'p')).toBeNull() // already there
    expect(due(now, 's', new Set([`${e.start}:Physics`]))).toBeNull()
  })
  it('the bar shows the event under way, else the next one within the horizon', () => {
    const now = 1_000 * MIN
    const live = ev('Physics', now - 10 * MIN)
    const later = ev('Lunch', now + 90 * MIN)
    expect(upNext([later, live], spaces, now, 12 * 60 * MIN)).toMatchObject({ title: 'Physics', spaceId: 'p', spaceName: 'Physics' })
    expect(upNext([later], spaces, now, 12 * 60 * MIN)).toEqual({ title: 'Lunch', start: later.start, end: later.end })
    expect(upNext([later], spaces, now, 60 * MIN)).toBeNull()
    // In the last five minutes of an event, the next one takes over.
    expect(upNext([ev('Physics', now - 47 * MIN), later], spaces, now, 12 * 60 * MIN)?.title).toBe('Lunch')
    const clock = () => '2:30 PM'
    expect([upNextWhen({ start: now - MIN }, now, clock), upNextWhen({ start: now + 12 * MIN }, now, clock), upNextWhen({ start: now + 90 * MIN }, now, clock)]).toEqual(['now', 'in 12 min', '2:30 PM'])
  })
  it('reads the helper output and drops junk', () => {
    expect(parseCalendarOutput('{"error":"denied"}')).toEqual({ state: 'denied' })
    expect(parseCalendarOutput('nope')).toEqual({ state: 'unavailable' })
    expect(parseCalendarOutput(JSON.stringify({ events: [{ title: 'B', start: 20, end: 30, calendar: 'School' }, { title: 'bad', start: 5, end: 5 }, { title: 'A', start: 10, end: 15 }] }))).toEqual({
      state: 'ok',
      events: [{ title: 'A', start: 10, end: 15, calendar: '' }, { title: 'B', start: 20, end: 30, calendar: 'School' }],
    })
  })
})
