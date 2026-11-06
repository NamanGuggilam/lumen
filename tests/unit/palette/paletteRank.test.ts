import { describe, expect, it } from 'vitest'
import type { PaletteIndex, PaletteResults } from '../../../src/shared/palette'
import { fuzzyMatch, mergeSuggestions, prepareIndex, rankPalette } from '../../../src/shared/paletteRank'

const NOW = 2_000_000_000_000
const baseIndex = (over: Partial<PaletteIndex> = {}): PaletteIndex => ({
  version: 1,
  activeSpaceId: 's1',
  spaces: [
    { id: 's1', name: 'Work', color: '#111111' },
    { id: 's2', name: 'Home', color: '#222222' },
  ],
  tabs: [],
  history: [],
  archived: [],
  actions: [],
  engineName: 'Google',
  searchTemplate: 'https://www.google.com/search?q=%s',
  ...over,
})
const hist = (url: string, title: string, frecency = 100) => ({ url, title, frecency, lastVisitAt: NOW, visitCount: 1 })
const tab = (id: string, title: string, url: string, spaceId = 's1', extra = {}) => ({
  id, spaceId, title, url, lastFocusedAt: NOW, locked: false, ...extra,
})
const rank = (idx: PaletteIndex, q: string, o = {}) => rankPalette(prepareIndex(idx), q, { now: NOW, ...o })
const section = (r: PaletteResults, s: string) => r.sections.find((x) => x.section === s)?.items ?? []

describe('fuzzyMatch', () => {
  it('is case-insensitive and returns ranges', () => {
    const m = fuzzyMatch('git', 'GitHub')!
    expect(m.ranges).toEqual([[0, 3]])
  })
  it('subsequence with boundary initials', () => {
    const m = fuzzyMatch('gh', 'Git Hub')!
    expect(m).not.toBeNull()
    expect(m.ranges).toEqual([[0, 1], [4, 5]])
  })
  it('rejects non-matches', () => {
    expect(fuzzyMatch('xyz', 'GitHub')).toBeNull()
    expect(fuzzyMatch('hit gz', 'GitHub')).toBeNull()
  })
  it('substring beats scattered subsequence; prefix beats middle', () => {
    expect(fuzzyMatch('doc', 'Docs')!.score).toBeGreaterThan(fuzzyMatch('doc', 'D o c s x')!.score)
    expect(fuzzyMatch('hub', 'Hub of things')!.score).toBeGreaterThan(fuzzyMatch('hub', 'xxhub')!.score)
  })
  it('camelCase boundaries count', () => {
    expect(fuzzyMatch('ng', 'newGroup')!.score).toBeGreaterThan(fuzzyMatch('ng', 'nxxxxgxx')?.score ?? 0)
  })
  it('multi-word queries match tokens in any order', () => {
    const m = fuzzyMatch('hub git', 'GitHub Pull Requests')!
    expect(m.ranges).toEqual([[0, 6]])
    expect(fuzzyMatch('pull git', 'GitHub Pull Requests')).not.toBeNull()
    expect(fuzzyMatch('pull zzz', 'GitHub Pull Requests')).toBeNull()
  })
})

describe('rankPalette', () => {
  it('empty query: recent tabs (current Space first) + actions, no top row', () => {
    const idx = baseIndex({
      tabs: [
        tab('a', 'Old', 'https://a.com', 's1', { lastFocusedAt: NOW - 5000 }),
        tab('b', 'Other', 'https://b.com', 's2', { lastFocusedAt: NOW }),
        tab('c', 'New', 'https://c.com', 's1', { lastFocusedAt: NOW - 10 }),
      ],
      actions: [{ key: 'x', title: 'Do X', keywords: [], action: { kind: 'createSpace' } }],
    })
    const r = rank(idx, '')
    expect(r.top).toBeNull()
    expect(section(r, 'tabs').map((i) => i.key)).toEqual(['tab:c', 'tab:a', 'tab:b'])
    expect(section(r, 'actions')).toHaveLength(1)
    expect(r.sections.map((s) => s.section)).toEqual(['tabs', 'actions'])
  })

  it('URL-looking input gives a Go to top row; text gives Search', () => {
    const r = rank(baseIndex(), 'github.com/foo')
    expect(r.top!.action).toEqual({ kind: 'go', url: 'https://github.com/foo' })
    expect(r.top!.title).toBe('Go to github.com/foo')
    const s = rank(baseIndex(), 'cats and dogs')
    expect(s.top!.action).toEqual({ kind: 'search', query: 'cats and dogs' })
    expect(s.top!.title).toBe('Search Google for “cats and dogs”')
  })

  it('exact title beats a fuzzy one', () => {
    const idx = baseIndex({
      history: [hist('https://x.com/1', 'The Rusty Notes Gazette'), hist('https://x.com/2', 'Rust')],
    })
    expect(section(rank(idx, 'rust'), 'history')[0]!.title).toBe('Rust')
    const idx2 = baseIndex({ history: [hist('https://x.com/1', 'r u s t y thing', 5000), hist('https://x.com/2', 'Rust', 5)] })
    expect(section(rank(idx2, 'rust'), 'history')[0]!.title).toBe('Rust')
  })

  it('host prefix ranks high', () => {
    const idx = baseIndex({
      history: [
        hist('https://example.com/a', 'A guide to the gith protocol and more'),
        hist('https://github.com/', 'GitHub'),
        hist('https://example.com/b', 'Nothing gith here either, really'),
      ],
    })
    expect(section(rank(idx, 'gith'), 'history')[0]!.action).toEqual({ kind: 'open', url: 'https://github.com/' })
    const hostOnly = baseIndex({ history: [hist('https://docs.example.org/x', 'Welcome'), hist('https://github.com/x', 'Welcome')] })
    expect(section(rank(hostOnly, 'gith'), 'history')[0]!.subtitle).toBe('github.com/x')
  })

  it('current-Space tab beats an equal other-Space tab, and chips only on other Spaces', () => {
    const idx = baseIndex({ tabs: [tab('o', 'Report', 'https://r.com/o', 's2'), tab('c', 'Report', 'https://r.com/c', 's1')] })
    const items = section(rank(idx, 'report'), 'tabs')
    expect(items.map((i) => i.key)).toEqual(['tab:c', 'tab:o'])
    expect(items[0]!.space).toBeUndefined()
    expect(items[1]!.space?.name).toBe('Home')
    // switching the active Space flips the order
    expect(section(rank(idx, 'report', { activeSpaceId: 's2' }), 'tabs')[0]!.key).toBe('tab:o')
  })

  it('locked tabs get a slight boost; recency breaks ties', () => {
    const idx = baseIndex({ tabs: [tab('a', 'Notes', 'https://n.com/a'), tab('b', 'Notes', 'https://n.com/b', 's1', { locked: true })] })
    expect(section(rank(idx, 'notes'), 'tabs')[0]!.key).toBe('tab:b')
    const idx2 = baseIndex({
      tabs: [tab('a', 'Notes', 'https://n.com/a', 's1', { lastFocusedAt: NOW - 86400e3 }), tab('b', 'Notes', 'https://n.com/b')],
    })
    expect(section(rank(idx2, 'notes'), 'tabs')[0]!.key).toBe('tab:b')
  })

  it('frequently visited beats once-visited with the same match', () => {
    const idx = baseIndex({ history: [hist('https://a.com/once', 'Recipes', 100), hist('https://b.com/often', 'Recipes', 4000)] })
    expect(section(rank(idx, 'recipes'), 'history')[0]!.subtitle).toBe('b.com/often')
  })

  it('open tabs are not duplicated in history', () => {
    const idx = baseIndex({
      tabs: [tab('t', 'GitHub', 'https://www.github.com/')],
      history: [hist('https://github.com', 'GitHub'), hist('https://github.com/pulls', 'Pull requests')],
    })
    const r = rank(idx, 'github')
    expect(section(r, 'tabs')[0]!.action).toEqual({ kind: 'switchTab', tabId: 't' })
    expect(section(r, 'history').map((i) => i.title)).toEqual(['Pull requests'])
  })

  it('archived honours includeArchived; actions match keywords and show shortcuts', () => {
    const idx = baseIndex({
      archived: [{ id: 'z', spaceId: 's1', title: 'Old doc', url: 'https://old.com', archivedAt: NOW }],
      actions: [{ key: 'k', title: 'Toggle dark mode', keywords: ['appearance'], shortcut: 'CmdOrCtrl+D', action: { kind: 'setTheme', theme: 'dark' } }],
    })
    expect(section(rank(idx, 'old'), 'archived')[0]!.action).toEqual({ kind: 'restoreArchived', id: 'z' })
    expect(section(rank(idx, 'old', { includeArchived: false }), 'archived')).toHaveLength(0)
    const a = section(rank(idx, 'appear'), 'actions')[0]!
    expect(a.shortcut).toBe('CmdOrCtrl+D')
    expect(section(rank(idx, 'dark'), 'actions')[0]!.titleMatches).toEqual([[7, 11]])
  })

  it('multi-word queries match across title and URL; maxPerSection caps', () => {
    const idx = baseIndex({
      history: [
        hist('https://news.ycombinator.com/item', 'Show HN: A thing'),
        hist('https://example.com/', 'Show off'),
        ...Array.from({ length: 10 }, (_, i) => hist(`https://s${i}.com/`, `Show HN ${i}`)),
      ],
    })
    const r = rank(idx, 'hn show', { maxPerSection: 3 })
    expect(section(r, 'history')).toHaveLength(3)
    expect(section(r, 'history').every((i) => i.title.includes('HN'))).toBe(true)
    expect(section(rank(idx, 'ycombinator thing'), 'history')[0]!.title).toBe('Show HN: A thing')
  })

  it('sections come in PALETTE_SECTIONS order', () => {
    const idx = baseIndex({
      tabs: [tab('t', 'foo', 'https://t.com')],
      history: [hist('https://h.com', 'foo')],
      archived: [{ id: 'z', spaceId: 's1', title: 'foo', url: 'https://z.com', archivedAt: NOW }],
      actions: [{ key: 'a', title: 'foo', keywords: [], action: { kind: 'createSpace' } }],
    })
    expect(rank(idx, 'foo').sections.map((s) => s.section)).toEqual(['tabs', 'history', 'archived', 'actions'])
  })
})

describe('mergeSuggestions', () => {
  it('appends a suggestions section, deduped against the top row, capped', () => {
    const r = rank(baseIndex(), 'rust')
    const m = mergeSuggestions(r, ['rust', 'Rust', 'rust lang', 'rust book', 'rust vs go', 'rust async', 'rust std'], 'rust', 3)
    const items = section(m, 'suggestions')
    expect(items.map((i) => i.title)).toEqual(['rust lang', 'rust book', 'rust vs go'])
    expect(items[0]!.action).toEqual({ kind: 'search', query: 'rust lang' })
    expect(m.sections.at(-1)!.section).toBe('suggestions')
  })
  it('ignores stale suggestions and replaces earlier ones', () => {
    const r = rank(baseIndex(), 'rust')
    expect(mergeSuggestions(r, ['x'], 'rus')).toBe(r)
    const once = mergeSuggestions(r, ['rust a'], 'rust')
    const twice = mergeSuggestions(once, ['rust b'], 'rust')
    expect(section(twice, 'suggestions').map((i) => i.title)).toEqual(['rust b'])
  })
})
