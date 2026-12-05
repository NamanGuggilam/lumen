import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { LATEST_SCHEMA_VERSION, runMigrations } from '../../../src/main/db/migrations'
import type { ArchivedTab, Folder, Space, Tab, WindowSession } from '../../../src/shared/model'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'

const space = (id: string, order = 0, extra: Partial<Space> = {}): Space => ({
  id, name: `S ${id}`, color: '#112233', order, createdAt: 1000 + order, partition: `persist:space-${id}`, ...extra,
})
const folder = (id: string, spaceId: string, order = 0): Folder => ({ id, spaceId, name: id, collapsed: true, order })
const tab = (id: string, spaceId: string, extra: Partial<Tab> = {}): Tab => ({
  id, spaceId, folderId: null, parentId: null, url: `https://e.com/${id}`, title: id, pinned: false, order: 0,
  createdAt: 1, lastFocusedAt: 2, ...extra,
})

let db: Db
beforeEach(() => { db = openDatabase(':memory:') })
afterEach(() => { db.close() })

describe('migrations', () => {
  it('fresh db is at latest version with foreign keys on', () => {
    expect(db.raw.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION)
    expect(db.raw.pragma('foreign_keys', { simple: true })).toBe(1)
  })
  it('running again is a no-op', () => {
    expect(runMigrations(db.raw)).toBe(LATEST_SCHEMA_VERSION)
  })
  it('applies only pending migrations and rolls back a failing one', () => {
    const calls: number[] = []
    const next = LATEST_SCHEMA_VERSION + 1
    expect(() =>
      runMigrations(db.raw, [
        { version: next, up: (d) => { calls.push(next); d.exec('CREATE TABLE t_new(x)'); throw new Error('boom') } },
      ]),
    ).toThrow('boom')
    expect(db.raw.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION)
    expect(db.raw.prepare("select 1 from sqlite_master where name='t_new'").get()).toBeUndefined()
    expect(calls).toEqual([next])
  })
})

describe('round trips', () => {
  it('space with and without icon', () => {
    db.spaces.upsert(space('a', 1, { icon: 'lucide:atom' }))
    db.spaces.upsert(space('b', 0))
    expect(db.spaces.all()).toEqual([space('b', 0), space('a', 1, { icon: 'lucide:atom' })])
    db.spaces.upsert(space('a', 1, { name: 'renamed' }))
    expect(db.spaces.all().find((s) => s.id === 'a')).toEqual(space('a', 1, { name: 'renamed' }))
  })
  it('folder', () => {
    db.spaces.upsert(space('a'))
    db.folders.upsert(folder('f', 'a'))
    expect(db.folders.all()).toEqual([folder('f', 'a')])
  })
  it('smart folder rules round-trip, and stored junk is cleaned on read', () => {
    db.spaces.upsert(space('a'))
    db.folders.upsert({ ...folder('f', 'a'), rules: ['arxiv.org', 'github.com/me'] })
    expect(db.folders.all()[0]!.rules).toEqual(['arxiv.org', 'github.com/me'])
    db.raw.prepare('UPDATE folders SET rules = ? WHERE id = ?').run('["ok.com", 5, "bad site"]', 'f')
    expect(db.folders.all()[0]!.rules).toEqual(['ok.com'])
    db.raw.prepare('UPDATE folders SET rules = ? WHERE id = ?').run('not json', 'f')
    expect(db.folders.all()[0]!.rules).toBeUndefined()
  })

  it('folders round-trip the tab-group flag and colour; a bad stored colour is dropped', () => {
    const db = openDatabase(':memory:')
    db.spaces.upsert(space('a'))
    db.folders.upsert({ ...folder('g', 'a'), group: true, color: '#8a9a7b' })
    expect(db.folders.all()[0]).toMatchObject({ group: true, color: '#8a9a7b' })
    db.raw.prepare("UPDATE folders SET color = 'javascript:x', grp = 0 WHERE id = 'g'").run()
    const back = db.folders.all()[0]!
    expect(back.group).toBeUndefined()
    expect(back.color).toBeUndefined()
  })
  it('tab with every optional field, and with none', () => {
    db.spaces.upsert(space('a'))
    db.folders.upsert(folder('f', 'a'))
    const full = tab('t1', 'a', {
      folderId: 'f', faviconUrl: 'https://e.com/i.png', pinned: true, pinnedUrl: 'https://home', zoom: 1.25,
      navHistory: { entries: [{ url: 'https://x', title: 'X' }, { url: 'https://y', title: 'Y' }], index: 1 },
    })
    const bare = tab('t2', 'a')
    db.tabs.upsert(full)
    db.tabs.upsert(bare)
    const all = db.tabs.all()
    expect(all).toContainEqual(full)
    expect(all).toContainEqual(bare)
    expect('zoom' in all.find((t) => t.id === 't2')!).toBe(false)
  })
  it('archived tabs: add, list order/paging, remove, purge', () => {
    db.spaces.upsert(space('a'))
    const mk = (id: string, at: number, extra: Partial<ArchivedTab> = {}): ArchivedTab => ({
      id, spaceId: 'a', url: 'https://' + id, title: id, archivedAt: at, reason: 'auto', ...extra,
    })
    db.archived.add([mk('1', 100, { faviconUrl: 'https://f', reason: 'manual' }), mk('2', 200), mk('3', 300)])
    expect(db.archived.list({ limit: 10, offset: 0 }).map((t) => t.id)).toEqual(['3', '2', '1'])
    expect(db.archived.list({ limit: 1, offset: 1 }).map((t) => t.id)).toEqual(['2'])
    expect(db.archived.list({ limit: 10, offset: 0 }).at(-1)).toEqual(mk('1', 100, { faviconUrl: 'https://f', reason: 'manual' }))
    expect(db.archived.purgeOlderThan(200)).toBe(1)
    db.archived.remove(['3'])
    expect(db.archived.list({ limit: 10, offset: 0 }).map((t) => t.id)).toEqual(['2'])
  })
  it('window session and settings', () => {
    expect(db.kv.getWindowSession()).toBeNull()
    const ws: WindowSession = {
      bounds: { x: 1, y: 2, width: 3, height: 4 }, activeSpaceId: 'a', activeTabBySpace: { a: 't' },
      sidebar: { width: 250, collapsed: false }, lastSeenAt: 99,
    }
    db.kv.setWindowSession(ws)
    expect(db.kv.getWindowSession()).toEqual(ws)
    expect(db.kv.getSettings()).toEqual(DEFAULT_SETTINGS)
    const s = { ...DEFAULT_SETTINGS, sidebar: { ...DEFAULT_SETTINGS.sidebar, side: 'right' as const } }
    db.kv.setSettings(s)
    expect(db.kv.getSettings()).toEqual(s)
  })
  it('repairs bad settings stored in kv', () => {
    db.kv.setRaw('settings', { version: 1, sidebar: { width: 9999 }, appearance: { theme: 'dark' } })
    const s = db.kv.getSettings()
    expect(s.appearance.theme).toBe('dark')
    expect(s.sidebar).toEqual(DEFAULT_SETTINGS.sidebar)
    db.raw.prepare("UPDATE kv SET value='not json{' WHERE key='settings'").run()
    expect(db.kv.getSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('cascades', () => {
  beforeEach(() => {
    db.spaces.upsert(space('a'))
    db.spaces.upsert(space('b', 1))
    db.folders.upsert(folder('f', 'a'))
    db.tabs.upsert(tab('t1', 'a', { folderId: 'f' }))
    db.tabs.upsert(tab('t2', 'b'))
    db.archived.add([{ id: 'x', spaceId: 'a', url: 'u', title: 't', archivedAt: 1, reason: 'auto' }])
  })
  it('deleting a space removes folders, tabs, archived tabs', () => {
    db.spaces.delete('a')
    expect(db.folders.all()).toEqual([])
    expect(db.tabs.all().map((t) => t.id)).toEqual(['t2'])
    expect(db.archived.list()).toEqual([])
  })
  it('deleting a folder nulls its tabs folder_id', () => {
    db.folders.delete('f')
    expect(db.tabs.all().find((t) => t.id === 't1')!.folderId).toBeNull()
  })
})

describe('applyChanges', () => {
  it('applies upserts and deletes together', () => {
    db.tabs.applyChanges({
      upsert: { spaces: [space('a')], folders: [folder('f', 'a')], tabs: [tab('t1', 'a', { folderId: 'f' }), tab('t2', 'a')] },
    })
    expect(db.tabs.all()).toHaveLength(2)
    db.tabs.applyChanges({ upsert: { tabs: [tab('t1', 'a', { folderId: 'f' })] }, delete: { tabs: ['t2'], folders: ['f'] } })
    expect(db.tabs.all()).toEqual([tab('t1', 'a', { folderId: null })])
  })
  it('rolls back the whole batch when one item fails', () => {
    db.spaces.upsert(space('a'))
    db.tabs.upsert(tab('keep', 'a'))
    expect(() =>
      db.tabs.applyChanges({
        upsert: { spaces: [space('new')], tabs: [tab('t1', 'a'), tab('bad', 'missing-space')] },
        delete: { tabs: ['keep'] },
      }),
    ).toThrow()
    expect(db.spaces.all().map((s) => s.id)).toEqual(['a'])
    expect(db.tabs.all().map((t) => t.id)).toEqual(['keep'])
  })
})

describe('history', () => {
  const T = 1_700_000_000_000
  it('records visits and updates counts/frecency', () => {
    const e1 = db.history.recordVisit({ url: 'https://a.com/', title: 'A', typed: false, at: T })
    expect(e1).toMatchObject({ visitCount: 1, typedCount: 0, lastVisitAt: T, frecency: 100 })
    const e2 = db.history.recordVisit({ url: 'https://a.com/', title: '', typed: true, at: T + 1000 })
    expect(e2).toMatchObject({ id: e1.id, title: 'A', visitCount: 2, typedCount: 1, lastVisitAt: T + 1000 })
    expect(e2.frecency).toBe(300) // (100 + 200)/2 * 2
    expect(db.history.topByFrecency(5)).toEqual([e2])
  })
  it('updateTitle is reflected in search', () => {
    db.history.recordVisit({ url: 'https://a.com/', title: '', typed: false, at: T })
    db.history.updateTitle('https://a.com/', 'Quantum Gravity')
    expect(db.history.search('quant', 5)).toHaveLength(1)
  })
  it('search ranks by frecency and prefix-matches per token', () => {
    db.history.recordVisit({ url: 'https://rare.com/black-hole', title: 'Black hole intro', typed: false, at: T - 200 * 86_400_000 })
    for (let i = 0; i < 3; i++) db.history.recordVisit({ url: 'https://hot.com/bh', title: 'Black holes explained', typed: true, at: T })
    db.history.recordVisit({ url: 'https://other.com/', title: 'Cooking', typed: false, at: T })
    expect(db.history.search('bla hol', 10).map((e) => e.url)).toEqual(['https://hot.com/bh', 'https://rare.com/black-hole'])
    expect(db.history.search('hot.com', 10).map((e) => e.url)).toEqual(['https://hot.com/bh'])
    expect(db.history.search('black cooking', 10)).toEqual([])
    expect(db.history.search('black', 1)).toHaveLength(1)
  })
  it('hostile FTS input never throws', () => {
    db.history.recordVisit({ url: 'https://a.com/', title: 'A "quoted" thing', typed: false, at: T })
    for (const q of ['"', '""', 'a OR', 'NOT', '*', 'a AND (b', 'title:foo', '^x', "it's", 'a - b', 'NEAR(a b)', '', '   ', '\u0000']) {
      expect(() => db.history.search(q, 5)).not.toThrow()
    }
    expect(db.history.search('"quoted"', 5)).toHaveLength(1)
    expect(db.history.search('quoted OR', 5)).toEqual([]) // OR is a plain word, not an operator
  })
  it('delete and clear keep FTS in sync', () => {
    db.history.recordVisit({ url: 'https://a.com/', title: 'Alpha', typed: false, at: T })
    db.history.recordVisit({ url: 'https://b.com/', title: 'Alpha beta', typed: false, at: T })
    db.history.delete('https://a.com/')
    expect(db.history.search('alpha', 5).map((e) => e.url)).toEqual(['https://b.com/'])
    expect(db.raw.prepare('select count(*) c from visits').get()).toEqual({ c: 1 })
    db.history.clear()
    expect(db.history.search('alpha', 5)).toEqual([])
    expect(db.history.topByFrecency(5)).toEqual([])
  })
})

describe('file database', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumen-db-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('uses WAL and persists across reopen without re-migrating', () => {
    const path = join(dir, 'lumen.db')
    const a = openDatabase(path)
    expect(a.raw.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(a.raw.pragma('synchronous', { simple: true })).toBe(1)
    a.spaces.upsert(space('a'))
    a.tabs.upsert(tab('t', 'a'))
    a.history.recordVisit({ url: 'https://a.com/', title: 'Persist', typed: false, at: 1 })
    a.close()
    const b = openDatabase(path)
    expect(b.raw.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION)
    expect(b.spaces.all()).toHaveLength(1)
    expect(b.tabs.all()).toHaveLength(1)
    expect(b.history.search('persist', 5)).toHaveLength(1)
    b.close()
  })
})

describe('migration 14: My notes', () => {
  it('creates the notes table; a search with LIKE wildcards in it matches literally', async () => {
    const { likePattern } = await import('../../../src/shared/notes')
    const ins = db.raw.prepare('INSERT INTO notes (id, text, created_at, updated_at) VALUES (?, ?, 1, ?)')
    ins.run('a', 'Sale: 50% off', 2)
    ins.run('b', 'Sale: 50 off', 3)
    const q = (s: string) => (db.raw.prepare("SELECT id FROM notes WHERE text LIKE ? ESCAPE '\\' ORDER BY updated_at DESC").all(likePattern(s)) as { id: string }[]).map((r) => r.id)
    expect(q('50%')).toEqual(['a'])
    expect(q('sale')).toEqual(['b', 'a'])
  })
})
