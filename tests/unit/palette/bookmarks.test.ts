import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db/connection'
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from '../../../src/main/db/migrations'
import type { BookmarkRow } from '../../../src/main/db/repos'
import { bookmarkEntries } from '../../../src/main/palette/indexer'
import { PALETTE_SECTIONS, type PaletteIndex } from '../../../src/shared/palette'
import { prepareIndex, rankPalette } from '../../../src/shared/paletteRank'

const bm = (id: string, title: string, url: string | null, parentId: string | null = null, kind: 'url' | 'folder' = 'url'): BookmarkRow => ({
  id, parentId, kind, title, url, order: 0, addedAt: 1, source: 'chrome',
})

const index = (over: Partial<PaletteIndex> = {}): PaletteIndex => ({
  version: 1,
  activeSpaceId: 's',
  spaces: [{ id: 's', name: 'S', color: '#888888' }],
  tabs: [],
  history: [],
  archived: [],
  actions: [],
  engineName: 'Google',
  searchTemplate: 'https://www.google.com/search?q=%s',
  ...over,
})

describe('bookmarks migration', () => {
  it('is exactly version 5 and creates the table', () => {
    expect(MIGRATIONS.some((m) => m.version === 5)).toBe(true)
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(5)
    const db = openDatabase(':memory:')
    db.bookmarks.upsertMany([bm('f', 'Bar', null, null, 'folder'), bm('a', 'A', 'https://a.com/', 'f')])
    expect(db.bookmarks.all().map((r) => r.id).sort()).toEqual(['a', 'f'])
    expect(db.bookmarks.count()).toEqual({ bookmarks: 1, folders: 1 })
    db.close()
  })
})

describe('bookmarkEntries', () => {
  it('returns links only, with their folder path', () => {
    const rows = [bm('f1', 'Bookmarks bar', null, null, 'folder'), bm('f2', 'Physics', null, 'f1', 'folder'), bm('a', 'Kerr', 'https://k.com/', 'f2'), bm('b', 'Top', 'https://t.com/')]
    expect(bookmarkEntries(rows)).toEqual([
      { id: 'a', title: 'Kerr', url: 'https://k.com/', folder: 'Bookmarks bar / Physics', addedAt: 1 },
      { id: 'b', title: 'Top', url: 'https://t.com/', addedAt: 1 },
    ])
  })
  it('survives a folder cycle', () => {
    const rows = [bm('x', 'X', null, 'y', 'folder'), bm('y', 'Y', null, 'x', 'folder'), bm('a', 'A', 'https://a.com/', 'x')]
    expect(() => bookmarkEntries(rows)).not.toThrow()
  })
})

describe('palette ranking with bookmarks', () => {
  const entries = [
    { id: '1', title: 'Kerr metric (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Kerr_metric', folder: 'Physics', addedAt: Date.now() },
    { id: '2', title: 'Recipes', url: 'https://food.example/', addedAt: Date.now() },
  ]
  it('shows a Bookmarks section between Tabs and History', () => {
    // ("In open pages" sits right after Tabs; it is filled asynchronously and absent from local ranking.)
    expect(PALETTE_SECTIONS.slice(0, 4)).toEqual(['tabs', 'content', 'bookmarks', 'history'])
    const prep = prepareIndex(
      index({
        bookmarks: entries,
        tabs: [{ id: 't', spaceId: 's', title: 'Kerr tab', url: 'https://other.example/kerr', lastFocusedAt: 1, locked: false }],
        history: [{ url: 'https://hist.example/kerr', title: 'Kerr history', frecency: 50, lastVisitAt: 1, visitCount: 3 }],
      }),
    )
    const r = rankPalette(prep, 'kerr')
    expect(r.sections.map((s) => s.section)).toEqual(['tabs', 'bookmarks', 'history'])
    const b = r.sections[1]!.items[0]!
    expect(b.title).toBe('Kerr metric (Wikipedia)')
    expect(b.subtitle).toBe('Physics · en.wikipedia.org/wiki/Kerr_metric')
    expect(b.action).toEqual({ kind: 'open', url: 'https://en.wikipedia.org/wiki/Kerr_metric' })
    expect(b.titleMatches).toEqual([[0, 4]])
  })
  it('does not list the same page under History, nor a bookmark that is already open', () => {
    const prep = prepareIndex(
      index({
        bookmarks: entries,
        history: [{ url: 'https://en.wikipedia.org/wiki/Kerr_metric', title: 'Kerr metric (Wikipedia)', frecency: 50, lastVisitAt: 1, visitCount: 3 }],
      }),
    )
    expect(rankPalette(prep, 'kerr').sections.map((s) => s.section)).toEqual(['bookmarks'])
    const open = prepareIndex(
      index({
        bookmarks: entries,
        tabs: [{ id: 't', spaceId: 's', title: 'Kerr', url: 'https://en.wikipedia.org/wiki/Kerr_metric', lastFocusedAt: 1, locked: false }],
      }),
    )
    expect(rankPalette(open, 'kerr').sections.map((s) => s.section)).toEqual(['tabs'])
  })
  it('ranks a bookmark above equally good history, respects maxPerSection, and works without a bookmarks field', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, title: `needle ${i}`, url: `https://n${i}.example/`, addedAt: 1 }))
    const r = rankPalette(prepareIndex(index({ bookmarks: many })), 'needle', { maxPerSection: 3 })
    expect(r.sections[0]!.items).toHaveLength(3)
    expect(rankPalette(prepareIndex(index()), 'needle').sections).toEqual([])
    const bScore = rankPalette(prepareIndex(index({ bookmarks: [many[0]!] })), 'needle').sections[0]!.items[0]!.score
    const hScore = rankPalette(prepareIndex(index({ history: [{ url: many[0]!.url, title: many[0]!.title, frecency: 0, lastVisitAt: 1, visitCount: 1 }] })), 'needle').sections[0]!.items[0]!.score
    expect(bScore).toBeGreaterThan(hScore)
  })
})
