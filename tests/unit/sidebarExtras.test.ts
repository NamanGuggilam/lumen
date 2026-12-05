import { describe, expect, it } from 'vitest'
import { eventWhen, outlineJumpScript, outlineScript, parseCalendarOutput, recentPages, sanitizeOutline } from '../../src/shared/sidebarExtras'

describe('page outline', () => {
  const heading = (tag: string, text: string, visible = true) => ({ tagName: tag, innerText: text, getClientRects: () => (visible ? [1] : []) })
  const run = (hs: unknown[]) => new Function('document', `return ${outlineScript()}`)({ querySelectorAll: () => hs })
  it('lists visible h1–h3 with their level and position; hidden and empty ones are skipped', () => {
    expect(run([heading('H1', '  Kerr\n metric '), heading('H2', 'Orbits', false), heading('H3', ''), heading('H2', 'ISCO')])).toEqual([
      { level: 1, text: 'Kerr metric', index: 0 },
      { level: 2, text: 'ISCO', index: 3 },
    ])
  })
  it('the jump script scrolls the heading at that position', () => {
    let scrolled = -1
    const hs = [0, 1, 2].map((i) => ({ scrollIntoView: () => (scrolled = i) }))
    expect(new Function('document', `return ${outlineJumpScript(2)}`)({ querySelectorAll: () => hs })).toBe(true)
    expect(scrolled).toBe(2)
    expect(new Function('document', `return ${outlineJumpScript(9)}`)({ querySelectorAll: () => hs })).toBe(false)
  })
  it('what a page returns is cleaned', () => {
    expect(sanitizeOutline([{ level: 9, text: ' a  b ', index: 2 }, { level: 1, text: '', index: 0 }, { level: 1, text: 'x', index: -1 }, 'junk', null])).toEqual([{ level: 3, text: 'a b', index: 2 }])
    expect(sanitizeOutline('nope')).toEqual([])
  })
})

describe('calendar', () => {
  it('parses the helper output; denied and junk are told apart', () => {
    expect(parseCalendarOutput('{"error":"denied"}')).toEqual({ state: 'denied' })
    expect(parseCalendarOutput('not json')).toEqual({ state: 'unavailable' })
    expect(parseCalendarOutput('{"events":"x"}')).toEqual({ state: 'unavailable' })
    expect(parseCalendarOutput('{"events":[{"title":"Later","start":200,"end":300,"calendar":"School"},{"title":" ","start":100,"end":150},{"start":"bad"}]}')).toEqual({
      state: 'ok',
      events: [
        { title: 'Untitled event', start: 100, end: 150, calendar: '' },
        { title: 'Later', start: 200, end: 300, calendar: 'School' },
      ],
    })
  })
  it('says when an event is, relative to now', () => {
    const now = new Date(2026, 11, 4, 10, 0).getTime()
    const at = (h: number, m = 0, d = 4) => new Date(2026, 11, d, h, m).getTime()
    const clock = (t: number) => `${new Date(t).getHours()}:${String(new Date(t).getMinutes()).padStart(2, '0')}`
    expect(eventWhen({ start: at(9, 30), end: at(10, 30) }, now, clock)).toBe('now')
    expect(eventWhen({ start: at(10, 25), end: at(11) }, now, clock)).toBe('in 25 min')
    expect(eventWhen({ start: at(12, 10), end: at(13) }, now, clock)).toBe('in 2 h 10 min')
    expect(eventWhen({ start: at(12), end: at(13) }, now, clock)).toBe('in 2 h')
    expect(eventWhen({ start: at(18, 30), end: at(19) }, now, clock)).toBe('18:30')
    expect(eventWhen({ start: at(9, 0, 5), end: at(10, 0, 5) }, now, clock)).toBe('tomorrow 9:00')
  })
})

describe('recent pages', () => {
  it('newest first, skipping pages that are open, repeats, and non-web addresses', () => {
    const hist = [
      { url: 'https://a.test/x/', title: 'A' },
      { url: 'https://a.test/x', title: 'A again' },
      { url: 'https://open.test/p?q=1', title: 'Open' },
      { url: 'lumen://settings', title: 'Settings' },
      { url: 'https://b.test/', title: '' },
      { url: 'https://c.test/', title: 'C' },
      { url: 'https://d.test/', title: 'D' },
    ]
    expect(recentPages(hist, ['https://open.test/p'])).toEqual([
      { url: 'https://a.test/x/', title: 'A' },
      { url: 'https://b.test/', title: 'https://b.test/' },
      { url: 'https://c.test/', title: 'C' },
    ])
  })
})
