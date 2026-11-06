import BetterSqlite3 from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { LATEST_SCHEMA_VERSION, MIGRATIONS, runMigrations } from '../../../src/main/db/migrations'
import type { Space, Tab } from '../../../src/shared/model'

const space = (id: string, order = 0, extra: Partial<Space> = {}): Space => ({
  id, name: `S ${id}`, color: '#112233', order, createdAt: 1000 + order, partition: `persist:space-${id}`, ...extra,
})
const tab = (id: string, spaceId: string, extra: Partial<Tab> = {}): Tab => ({
  id, spaceId, folderId: null, parentId: null, url: `https://e.com/${id}`, title: id, pinned: false, order: 0,
  createdAt: 1, lastFocusedAt: 2, ...extra,
})

let db: Db
beforeEach(() => { db = openDatabase(':memory:') })
afterEach(() => { db.close() })

describe('Phase 2.75 columns and kv', () => {
  it('tab subpage fields round-trip and are omitted when unset', () => {
    db.spaces.upsert(space('a'))
    db.tabs.upsert(tab('p', 'a', { collapsed: true, customTitle: 'Reading list' }))
    db.tabs.upsert(tab('c', 'a', { parentId: 'p' }))
    const all = db.tabs.all()
    expect(all.find((t) => t.id === 'p')).toEqual(tab('p', 'a', { collapsed: true, customTitle: 'Reading list' }))
    expect(all.find((t) => t.id === 'c')).toEqual(tab('c', 'a', { parentId: 'p' }))
    expect('collapsed' in all.find((t) => t.id === 'c')!).toBe(false)
    db.tabs.upsert(tab('p', 'a'))
    expect(db.tabs.all().find((t) => t.id === 'p')).toEqual(tab('p', 'a'))
  })
  it('space kind and private round-trip; normal spaces omit them', () => {
    db.spaces.upsert(space('n'))
    db.spaces.upsert(space('i', 5, { kind: 'inbox', partition: 'persist:space-inbox' }))
    db.spaces.upsert(space('p', 1, { private: true, partition: 'space-private-p' }))
    const all = db.spaces.all()
    expect(all.find((s) => s.id === 'n')).toEqual(space('n'))
    expect(all.find((s) => s.id === 'i')).toEqual(space('i', 5, { kind: 'inbox', partition: 'persist:space-inbox' }))
    expect(all.find((s) => s.id === 'p')).toEqual(space('p', 1, { private: true, partition: 'space-private-p' }))
  })
  it('closed stack round-trips, keeps the last 25, tolerates garbage', () => {
    expect(db.kv.getClosedStack()).toEqual([])
    const stack = Array.from({ length: 30 }, (_, i) => tab(`t${i}`, 'a', { order: i, parentId: i ? 't0' : null, customTitle: `c${i}` }))
    db.kv.setClosedStack(stack)
    const back = db.kv.getClosedStack()
    expect(back).toHaveLength(25)
    expect(back).toEqual(stack.slice(5))
    db.kv.setRaw('closed_stack', { nope: true })
    expect(db.kv.getClosedStack()).toEqual([])
    db.kv.setRaw('closed_stack', [1, null, tab('ok', 'a')])
    expect(db.kv.getClosedStack().map((t) => t.id)).toEqual(['ok'])
  })
  it('deleting a space removes its parent and child tabs', () => {
    db.spaces.upsert(space('a'))
    db.tabs.upsert(tab('p', 'a'))
    db.tabs.upsert(tab('c', 'a', { parentId: 'p' }))
    db.spaces.delete('a')
    expect(db.tabs.all()).toEqual([])
  })
})

describe('migration 2: folders become subpages (from a Phase-2 database)', () => {
  const insTab = (
    d: BetterSqlite3.Database, id: string, spaceId: string, order: number,
    o: { folder?: string; pinned?: boolean; title?: string } = {},
  ) =>
    d.prepare(
      `INSERT INTO tabs (id, space_id, folder_id, url, title, pinned, pinned_url, sort_order, created_at, last_focused_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
    ).run(id, spaceId, o.folder ?? null, `https://e.com/${id}`, o.title ?? id, o.pinned ? 1 : 0, o.pinned ? `https://e.com/${id}` : null, order)

  function phase2(): BetterSqlite3.Database {
    const d = new BetterSqlite3(':memory:')
    d.pragma('foreign_keys = ON')
    runMigrations(d, [MIGRATIONS[0]!])
    expect(d.pragma('user_version', { simple: true })).toBe(1)
    const sp = d.prepare('INSERT INTO spaces (id, name, color, sort_order, created_at, partition) VALUES (?,?,?,?,?,?)')
    sp.run('s1', 'Physics', '#112233', 0, 1, 'persist:space-s1')
    sp.run('s2', 'Apps', '#112233', 1, 2, 'persist:space-s2')
    const fo = d.prepare('INSERT INTO folders (id, space_id, name, collapsed, sort_order) VALUES (?,?,?,?,?)')
    // s1 loose list (tabs and folders share one ordering):
    //   0 a, 1 [Black holes: bh1 bh2 bh3] (collapsed), 2 b, 3 [Empty], 4 [x: x], 5 c, 6 [Papers: p1 p2]
    insTab(d, 'a', 's1', 0)
    fo.run('fBH', 's1', 'Black holes', 1, 1)
    insTab(d, 'bh2', 's1', 1, { folder: 'fBH' })
    insTab(d, 'bh1', 's1', 0, { folder: 'fBH' })
    insTab(d, 'bh3', 's1', 2, { folder: 'fBH' })
    insTab(d, 'b', 's1', 2)
    fo.run('fEmpty', 's1', 'Empty', 0, 3)
    fo.run('fSame', 's1', 'x', 0, 4)
    insTab(d, 'x', 's1', 0, { folder: 'fSame', title: 'x' })
    insTab(d, 'c', 's1', 5)
    fo.run('fPapers', 's1', 'Papers', 0, 6)
    insTab(d, 'p1', 's1', 0, { folder: 'fPapers' })
    insTab(d, 'p2', 's1', 1, { folder: 'fPapers' })
    insTab(d, 'pin1', 's1', 0, { pinned: true })
    insTab(d, 'pin2', 's1', 1, { pinned: true })
    // s2: a one-tab folder then a loose tab
    fo.run('fS2', 's2', 'Solo', 1, 0)
    insTab(d, 'q', 's2', 0, { folder: 'fS2', title: 'Quasars' })
    insTab(d, 'r', 's2', 1)
    return d
  }

  it("turns each folder into a parent tab in the folder's slot", () => {
    const d = phase2()
    expect(runMigrations(d)).toBe(LATEST_SCHEMA_VERSION)
    const rows = (spaceId: string) =>
      d.prepare('SELECT id, parent_id, sort_order, custom_title, collapsed, pinned FROM tabs WHERE space_id = ? ORDER BY sort_order').all(spaceId) as any[]
    const s1 = rows('s1')
    const topRows = s1.filter((r) => !r.pinned && r.parent_id === null)
    expect(topRows.map((r) => r.id)).toEqual(['a', 'bh1', 'b', 'x', 'c', 'p1'])
    expect(topRows.map((r) => r.sort_order)).toEqual([0, 1, 2, 3, 4, 5])
    const by = (id: string) => s1.find((r) => r.id === id)
    expect(s1.filter((r) => r.parent_id === 'bh1').map((r) => [r.id, r.sort_order])).toEqual([['bh2', 0], ['bh3', 1]])
    expect(s1.filter((r) => r.parent_id === 'p1').map((r) => [r.id, r.sort_order])).toEqual([['p2', 0]])
    expect(by('bh1')).toMatchObject({ custom_title: 'Black holes', collapsed: 1 })
    expect(by('p1')).toMatchObject({ custom_title: 'Papers', collapsed: 0 })
    expect(by('x').custom_title).toBeNull() // folder name equals the tab title
    expect(by('a').custom_title).toBeNull()
    expect(s1.filter((r) => r.pinned).map((r) => [r.id, r.sort_order])).toEqual([['pin1', 0], ['pin2', 1]])
    const s2 = rows('s2')
    expect(s2.find((r) => r.id === 'q')).toMatchObject({ parent_id: null, sort_order: 0, custom_title: 'Solo', collapsed: 0 })
    expect(s2.find((r) => r.id === 'r')).toMatchObject({ parent_id: null, sort_order: 1 })
    // folders are gone, folder_id cleared everywhere, no tab lost
    expect(d.prepare('SELECT count(*) c FROM folders').get()).toEqual({ c: 0 })
    expect(d.prepare('SELECT count(*) c FROM tabs WHERE folder_id IS NOT NULL').get()).toEqual({ c: 0 })
    expect(d.prepare('SELECT count(*) c FROM tabs').get()).toEqual({ c: 13 })
    // new space columns default sanely
    expect(d.prepare("SELECT kind, private FROM spaces WHERE id = 's1'").get()).toEqual({ kind: 'normal', private: 0 })
    d.close()
  })

  it('openDatabase migrates a Phase-2 file and the repos read it back as model data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lumen-mig-'))
    try {
      const path = join(dir, 'p2.db')
      const raw = new BetterSqlite3(path)
      runMigrations(raw, [MIGRATIONS[0]!])
      raw.exec(`INSERT INTO spaces (id, name, color, sort_order, created_at, partition) VALUES ('s','S','#112233',0,1,'persist:space-s');
        INSERT INTO folders VALUES ('f','s','Reads',0,0);
        INSERT INTO tabs (id,space_id,folder_id,url,title,sort_order,created_at,last_focused_at) VALUES
          ('t1','s','f','https://1','One',0,1,1),('t2','s','f','https://2','Two',1,1,1),('t3','s',NULL,'https://3','Three',1,1,1);`)
      raw.close()
      const db2 = openDatabase(path)
      const tabs = db2.tabs.all()
      expect(tabs.find((t) => t.id === 't1')).toMatchObject({ parentId: null, customTitle: 'Reads', folderId: null, order: 0 })
      expect(tabs.find((t) => t.id === 't2')).toMatchObject({ parentId: 't1', order: 0, folderId: null })
      expect(tabs.find((t) => t.id === 't3')).toMatchObject({ parentId: null, order: 1 })
      expect(db2.folders.all()).toEqual([])
      expect(db2.raw.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION)
      db2.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('migrating an empty Phase-2 database is fine', () => {
    const d = new BetterSqlite3(':memory:')
    runMigrations(d, [MIGRATIONS[0]!])
    expect(runMigrations(d)).toBe(LATEST_SCHEMA_VERSION)
    d.close()
  })
})

describe('Phase 4: snooze + archived parent_id', () => {
  it('snoozed_until round-trips and is omitted when unset', () => {
    db.spaces.upsert(space('a'))
    db.tabs.upsert(tab('s', 'a', { snoozedUntil: 12345 }))
    db.tabs.upsert(tab('n', 'a'))
    const all = db.tabs.all()
    expect(all.find((t) => t.id === 's')).toEqual(tab('s', 'a', { snoozedUntil: 12345 }))
    expect('snoozedUntil' in all.find((t) => t.id === 'n')!).toBe(false)
    db.tabs.upsert(tab('s', 'a'))
    expect('snoozedUntil' in db.tabs.all().find((t) => t.id === 's')!).toBe(false)
  })
  it('archived parentId round-trips; omitted when absent', () => {
    db.spaces.upsert(space('a'))
    db.archived.add([
      { id: 'x', spaceId: 'a', url: 'u', title: 't', archivedAt: 2, reason: 'manual', parentId: 'p' },
      { id: 'y', spaceId: 'a', url: 'u', title: 't', archivedAt: 1, reason: 'auto' },
    ])
    const list = db.archived.list()
    expect(list.find((t) => t.id === 'x')?.parentId).toBe('p')
    expect('parentId' in list.find((t) => t.id === 'y')!).toBe(false)
  })
  it('upgrade from v2 gains the new columns', () => {
    expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(3)
    const old = new BetterSqlite3(':memory:')
    runMigrations(old, MIGRATIONS.filter((m) => m.version <= 2))
    old.prepare("INSERT INTO spaces (id,name,color,sort_order,created_at,partition) VALUES ('a','A','#112233',0,1,'p')").run()
    old.prepare("INSERT INTO tabs (id,space_id,url,title,sort_order,created_at,last_focused_at) VALUES ('t','a','u','t',0,1,1)").run()
    old.prepare("INSERT INTO archived_tabs (id,space_id,url,title,archived_at,reason) VALUES ('z','a','u','t',1,'auto')").run()
    expect(runMigrations(old)).toBe(LATEST_SCHEMA_VERSION)
    expect((old.prepare('SELECT snoozed_until FROM tabs').get() as { snoozed_until: number | null }).snoozed_until).toBeNull()
    expect((old.prepare('SELECT parent_id FROM archived_tabs').get() as { parent_id: string | null }).parent_id).toBeNull()
    old.close()
  })
})
