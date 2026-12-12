import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings } from '../../src/shared/settings'
import { zenClock, zenPullLine, parseZenState, ZEN_DEFAULT_SITES, ZEN_DIR, zenBlocks, zenHost, zenSite, zenStateText, zenTabMatches, zenTaskAllows, zenTaskPlan, zenTaskWords } from '../../src/shared/zen'

describe('zen', () => {
  it('reads the shared state file: missing, empty or malformed means off', () => {
    expect(parseZenState('{"on": true, "since": 1765500000000}')).toEqual({ on: true, since: 1765500000000 })
    expect(parseZenState('{"on": false, "since": 5}')).toEqual({ on: false, since: 5 })
    for (const bad of [null, undefined, '', 'nope', '{"on": "yes"}', '[]', '{"on": 1}']) expect(parseZenState(bad).on).toBe(false)
    expect(parseZenState(zenStateText(true, 42))).toEqual({ on: true, since: 42 })
  })
  it('a listed site rests, with its subdomains; other sites and other kinds of address do not', () => {
    const blocks = (u: string) => zenBlocks(u, ZEN_DEFAULT_SITES)
    for (const u of ['https://www.netflix.com/browse', 'https://netflix.com', 'https://www.youtube.com/watch?v=1', 'https://m.youtube.com/', 'https://old.reddit.com/r/physics', 'https://x.com/home', 'http://twitch.tv/', 'https://www.crunchyroll.com/'])
      expect(blocks(u), u).toBe(true)
    for (const u of ['https://arxiv.org/abs/1', 'https://notnetflix.com/', 'https://netflix.com.example.org/', 'https://example.com/?next=youtube.com', 'lumen://settings', 'about:blank', 'file:///x', 'not a url'])
      expect(blocks(u), u).toBe(false)
  })
  it('YouTube Music stays: an exception is never rested, though youtube.com covers it', () => {
    expect(zenBlocks('https://music.youtube.com/watch?v=1', ZEN_DEFAULT_SITES)).toBe(false)
    expect(zenBlocks('https://music.youtube.com/', ['youtube.com'], [])).toBe(true) // without the exception it would rest
    expect(zenBlocks('https://www.youtube.com/', ['youtube.com'], ['music.youtube.com'])).toBe(true)
  })
  it('entries may be typed as addresses', () => {
    expect([zenHost('https://www.Netflix.com/browse'), zenHost(' reddit.com '), zenHost('')]).toEqual(['netflix.com', 'reddit.com', ''])
    expect(zenBlocks('https://www.netflix.com/', ['https://www.Netflix.com/browse'])).toBe(true)
  })
  it('settings: the default list, the exception and the calm window; an older profile gets them', () => {
    expect(DEFAULT_SETTINGS.zen).toEqual({ sites: ZEN_DEFAULT_SITES, exceptions: ['music.youtube.com'], hideChrome: true })
    expect(loadSettings({ version: 43 }).zen.sites).toContain('netflix.com')
    expect(loadSettings({ version: 44, zen: { sites: ['example.com'], hideChrome: false } }).zen).toEqual({ sites: ['example.com'], exceptions: ['music.youtube.com'], hideChrome: false })
  })
})

describe('task Zen', () => {
  it('reads contract v2: task, suggested sites and music are optional, and junk in them is dropped', () => {
    expect(ZEN_DIR).toBe('DeskZen')
    expect(parseZenState('{"on":true,"since":7,"task":" ACT  prep ","allow":["wiley.com","https://www.ACT.org/x",5,""],"music":true}')).toEqual({ on: true, since: 7, task: 'ACT prep', allow: ['wiley.com', 'act.org'], music: true })
    expect(parseZenState('{"on":true,"since":7}')).toEqual({ on: true, since: 7 })
    expect(parseZenState('{"on":true,"since":7,"task":"","allow":"nope","music":"yes"}')).toEqual({ on: true, since: 7 })
    // Lumen's own command writes on or off only: turning Zen off clears the task.
    expect(parseZenState(zenStateText(false, 9))).toEqual({ on: false, since: 9 })
  })
  it('matches a tab by a whole word of the task, three letters or more', () => {
    const words = zenTaskWords('ACT prep')
    expect(words).toEqual(['act', 'prep'])
    expect(zenTaskWords('do my AP hw')).toEqual([]) // nothing long enough: nothing matches by word
    const yes = [
      { title: 'Wiley ACT Prep', url: 'https://www.wiley.com/course/123' },
      { title: 'Practice test', url: 'https://example.org/act-prep/test-1' },
      { title: 'Meal prep ideas', url: 'https://food.example/' },
    ]
    const no = [
      { title: 'Activity', url: 'https://example.com/activity' },
      { title: 'React', url: 'https://react.dev/learn' },
      { title: 'Preparing for exams', url: 'https://example.com/exact/factor' },
    ]
    for (const t of yes) expect(zenTabMatches(t, words), t.title).toBe(true)
    for (const t of no) expect(zenTabMatches(t, words), t.title).toBe(false)
  })
  it('plans which tabs stay and which sites are open', () => {
    const tabs = [
      { id: 'w', title: 'Wiley ACT Prep', url: 'https://www.wiley.com/act' },
      { id: 'w2', title: 'My account', url: 'https://learn.wiley.com/account' }, // same site as a kept tab
      { id: 'a', title: 'Registration', url: 'https://my.act.org/' }, // a suggested site
      { id: 'r', title: 'React', url: 'https://react.dev/' },
      { id: 'y', title: 'Lofi', url: 'https://www.youtube.com/watch?v=1' },
      { id: 's', title: 'Settings', url: 'lumen://settings' },
    ]
    const plan = zenTaskPlan(tabs, 'ACT prep', ['act.org'], 'y')
    expect([...plan.keep].sort()).toEqual(['a', 'w', 'w2'])
    expect(plan.sites.sort()).toEqual(['act.org', 'wiley.com'])
    // Nothing belongs to the task: the tab you were on stays, and its site is open.
    const none = zenTaskPlan(tabs, 'taxes', [], 'y')
    expect([...none.keep]).toEqual(['y'])
    expect(none.sites).toEqual(['youtube.com'])
    expect([...zenTaskPlan(tabs, 'taxes', [], null).keep]).toEqual([])
  })
  it('a site is the last two labels of a host, three under a country suffix; an address or a bare name is itself', () => {
    expect([zenSite('learn.wiley.com'), zenSite('www.bbc.co.uk'), zenSite('127.0.0.1'), zenSite('localhost'), zenSite('a.b.localhost')]).toEqual(['wiley.com', 'bbc.co.uk', '127.0.0.1', 'localhost', 'b.localhost'])
  })
  it('during a task, pages open only on its sites and on the search engine; other kinds of address are left alone', () => {
    const allows = (u: string) => zenTaskAllows(u, ['wiley.com', 'act.org'], 'https://www.google.com/search?q=%s')
    for (const u of ['https://www.wiley.com/x', 'https://learn.wiley.com/', 'https://act.org/', 'https://www.google.com/search?q=act', 'https://www.google.com/', 'lumen://settings', 'about:blank']) expect(allows(u), u).toBe(true)
    for (const u of ['https://www.youtube.com/', 'https://notwiley.com/', 'https://wiley.com.evil.example/', 'https://mail.google.com/', 'https://en.wikipedia.org/wiki/ACT_(test)']) expect(allows(u), u).toBe(false)
  })
})

describe('zen contract v3: timed sessions and the shared log', () => {
  it('reads until only while on, and ignores a bad one', () => {
    expect(parseZenState('{"on": true, "since": 10, "until": 99}')).toEqual({ on: true, since: 10, until: 99 })
    expect(parseZenState('{"on": false, "since": 10, "until": 99}')).toEqual({ on: false, since: 10 })
    expect(parseZenState('{"on": true, "since": 10, "until": "soon"}')).toEqual({ on: true, since: 10 })
  })
  it('the clock counts down a timed session and up an open one', () => {
    expect(zenClock(0, 25 * 60_000, 60_000)).toBe('24 min left')
    expect(zenClock(1_000_000, null, 1_000_000 + 12.5 * 60_000)).toBe('12 min')
    expect(zenClock(0, null, 5)).toBe('')
  })
  it('a pull is one JSON line naming Lumen', () => {
    const line = zenPullLine(7, 'youtube.com')
    expect(line.endsWith('\n')).toBe(true)
    expect(JSON.parse(line)).toEqual({ t: 7, app: 'Lumen', what: 'youtube.com' })
  })
})
