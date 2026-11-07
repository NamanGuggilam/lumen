import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { PrivateArchive, purgeStoredPrivate, scrubChanges, scrubSession, scrubTabs } from '../../../src/main/privacy/privateSpaces'
import type { ArchivedTab, Space, Tab, WindowSession } from '../../../src/shared/model'

const space = (id: string, extra: Partial<Space> = {}): Space => ({ id, name: id, color: '#112233', order: 0, createdAt: 1, partition: `persist:space-${id}`, ...extra })
const tab = (id: string, spaceId: string): Tab => ({ id, spaceId, folderId: null, parentId: null, url: `https://e.com/${id}`, title: id, pinned: false, order: 0, createdAt: 1, lastFocusedAt: 2 })
const arch = (id: string, spaceId: string, at = 1): ArchivedTab => ({ id, spaceId, url: 'https://e.com', title: id, archivedAt: at, reason: 'manual' })

describe('scrubChanges', () => {
  it('turns private Space and tab upserts into deletes', () => {
    const out = scrubChanges(
      { upsert: { spaces: [space('n'), space('p', { private: true })], tabs: [tab('t1', 'n'), tab('t2', 'p')] } },
      new Set(['p']),
    )
    expect(out.upsert?.spaces?.map((s) => s.id)).toEqual(['n'])
    expect(out.upsert?.tabs?.map((t) => t.id)).toEqual(['t1'])
    expect(out.delete?.tabs).toEqual(['t2'])
    expect(out.delete?.spaces).toEqual(['p'])
  })
  it('a tab moved from a normal Space into a private one deletes its stored row', () => {
    const out = scrubChanges({ upsert: { tabs: [tab('t', 'p')] } }, new Set(['p']))
    expect(out.upsert?.tabs).toEqual([])
    expect(out.delete?.tabs).toEqual(['t'])
  })
  it('keeps existing deletes', () => {
    expect(scrubChanges({ delete: { tabs: ['x'] } }, new Set()).delete?.tabs).toEqual(['x'])
  })
})

describe('scrub helpers', () => {
  it('closed stack drops private tabs', () => {
    expect(scrubTabs([tab('a', 'n'), tab('b', 'p')], new Set(['p'])).map((t) => t.id)).toEqual(['a'])
  })
  it('session never names a private Space', () => {
    const s: WindowSession = {
      bounds: null,
      activeSpaceId: 'p',
      activeTabBySpace: { p: 't2', n: 't1' },
      sidebar: { width: 1, collapsed: false },
      lastSeenAt: 0,
      splits: { p: {} as never, n: {} as never },
    }
    const out = scrubSession(s, new Set(['p']), 'n')
    expect(out.activeSpaceId).toBe('n')
    expect(out.activeTabBySpace).toEqual({ n: 't1' })
    expect(Object.keys(out.splits ?? {})).toEqual(['n'])
  })
})

describe('PrivateArchive', () => {
  it('lists newest first, takes, and drops by Space', () => {
    const a = new PrivateArchive()
    a.add([arch('1', 'p', 1), arch('2', 'p', 5), arch('3', 'q', 3)])
    expect(a.list().map((x) => x.id)).toEqual(['2', '3', '1'])
    expect(a.take(['2']).map((x) => x.id)).toEqual(['2'])
    a.dropSpace('p')
    expect(a.list().map((x) => x.id)).toEqual(['3'])
  })
})

describe('purgeStoredPrivate', () => {
  let db: Db
  beforeEach(() => {
    db = openDatabase(':memory:')
  })
  afterEach(() => {
    db.close()
  })
  it('removes private Spaces, their tabs and archive rows, and nothing else', () => {
    db.tabs.applyChanges({ upsert: { spaces: [space('n'), space('p', { private: true })], tabs: [tab('t1', 'n'), tab('t2', 'p')] } })
    db.archived.add([arch('a1', 'n'), arch('a2', 'p')])
    expect(purgeStoredPrivate(db.raw)).toBe(1)
    expect(db.tabs.all().map((t) => t.id)).toEqual(['t1'])
    expect(db.archived.list({ limit: 10 }).map((a) => a.id)).toEqual(['a1'])
  })
})
