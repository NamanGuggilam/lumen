import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db/connection'
import { MIGRATIONS, runMigrations } from '../../../src/main/db/migrations'
import { BrowserModel } from '../../../src/main/model'
import { planProfiles, type PlanSpace } from '../../../src/main/profiles/plan'
import { backupBeforeProfiles, migrateToProfiles, partitionHasData } from '../../../src/main/profiles/migrate'
import { ProfileStore } from '../../../src/main/profiles/store'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'
import { FRESH_PERSONAL_PARTITION, PERSONAL_PROFILE_ID } from '../../../src/shared/profiles'

const sp = (id: string, name: string, extra: Partial<PlanSpace> = {}): PlanSpace => ({ id, name, partition: `persist:space-${id}`, ...extra })
const inbox: PlanSpace = { id: 'inbox', name: 'Inbox', partition: 'persist:space-inbox', kind: 'inbox' }
let n = 0
const newId = () => `pid${++n}`

describe('planProfiles', () => {
  it('owner-like case', () => {
    const data = new Set(['persist:space-school1'])
    const plan = planProfiles({
      spaces: [sp('school1', 'School'), sp('ent', 'Entertainment'), sp('res', 'Research'), sp('school2', 'School'), inbox],
      hasData: (p) => data.has(p),
      newId,
    })
    expect(plan.profiles.map((p) => [p.id === PERSONAL_PROFILE_ID ? 'personal' : 'new', p.name, p.partition])).toEqual([
      ['personal', 'Personal', 'persist:space-inbox'],
      ['new', 'School', 'persist:space-school1'],
    ])
    const school = plan.profiles[1]!.id
    expect(plan.assignments).toEqual({ inbox: 'personal', school1: school, ent: 'personal', res: 'personal', school2: school })
  })
  it('no inbox: Personal gets a fresh partition; data spaces still become profiles', () => {
    const plan = planProfiles({ spaces: [sp('a', 'Work')], hasData: () => true, newId })
    expect(plan.profiles[0]!.partition).toBe(FRESH_PERSONAL_PARTITION)
    expect(plan.profiles[1]!.partition).toBe('persist:space-a')
  })
  it('private spaces never get a profile; fresh install has only Personal', () => {
    const plan = planProfiles({
      spaces: [sp('p', 'Secret', { private: true, partition: 'space-private-p' }), sp('q', 'Q', { partition: 'space-private-q' })],
      hasData: () => true,
      newId,
    })
    expect(plan.assignments).toEqual({ p: null, q: null })
    const fresh = planProfiles({ spaces: [], hasData: () => false, newId })
    expect(fresh.profiles).toHaveLength(1)
    expect(fresh.profiles[0]!.partition).toBe(FRESH_PERSONAL_PARTITION)
  })
  it('duplicate names join case-insensitively, also when both have data; empty-before-data goes to Personal', () => {
    const plan = planProfiles({ spaces: [sp('e', 'Lab'), sp('a', 'Work'), sp('b', 'work')], hasData: (p) => p !== 'persist:space-e', newId })
    expect(plan.assignments.e).toBe('personal')
    expect(plan.assignments.b).toBe(plan.assignments.a)
    expect(plan.profiles).toHaveLength(2)
  })
})

describe('migrateToProfiles on a v6 database + fixture userData', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lumen-prof-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function v6(path: string): void {
    const raw = new BetterSqlite3(path)
    raw.pragma('journal_mode = WAL')
    runMigrations(raw, MIGRATIONS.filter((m) => m.version <= 6))
    const ins = raw.prepare('INSERT INTO spaces (id, name, color, sort_order, created_at, partition, kind, private) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    ins.run('s1', 'School', '#112233', 0, 1, 'persist:space-s1', 'normal', 0)
    ins.run('ent', 'Entertainment', '#112233', 1, 2, 'persist:space-ent', 'normal', 0)
    ins.run('res', 'Research', '#112233', 2, 3, 'persist:space-res', 'normal', 0)
    ins.run('s2', 'School', '#112233', 3, 4, 'persist:space-s2', 'normal', 0)
    ins.run('inbox', 'Inbox', '#112233', 1_000_000, 5, 'persist:space-inbox', 'inbox', 0)
    raw.close()
  }

  it('maps the owner case, backs up, is idempotent and never touches partition dirs', () => {
    const parts = join(dir, 'Partitions')
    mkdirSync(join(parts, 'space-inbox'), { recursive: true })
    writeFileSync(join(parts, 'space-inbox', 'Cookies'), 'x')
    mkdirSync(join(parts, 'space-s1', 'Local Storage'), { recursive: true })
    writeFileSync(join(parts, 'space-s1', 'Local Storage', 'leveldb'), 'y')
    mkdirSync(join(parts, 'space-ent'), { recursive: true }) // empty dir
    mkdirSync(join(parts, 'panels'), { recursive: true })
    writeFileSync(join(parts, 'panels', 'Cookies'), 'z')
    const snapshot = () => JSON.stringify(readdirSync(parts, { recursive: true }).sort())
    const before = snapshot()
    const dbPath = join(dir, 'lumen.db')
    v6(dbPath)

    const db = openDatabase(dbPath) // backup happens before schema 7
    const backups = readdirSync(dir).filter((f) => f.startsWith('lumen.db.pre-profiles-'))
    expect(backups).toHaveLength(1)
    const old = new BetterSqlite3(join(dir, backups[0]!), { readonly: true })
    expect(old.pragma('user_version', { simple: true })).toBe(6)
    old.close()

    const summary = migrateToProfiles(db.raw, dir, newId)
    expect(summary).toContain('Personal=persist:space-inbox')
    const profiles = db.raw.prepare('SELECT id, name, partition FROM profiles ORDER BY name').all() as { id: string; name: string; partition: string }[]
    expect(profiles.map((p) => p.name)).toEqual(['Personal', 'School'])
    const school = profiles.find((p) => p.name === 'School')!
    const by = Object.fromEntries(db.spaces.all().map((s) => [s.id, s]))
    expect(by.inbox).toMatchObject({ profileId: 'personal', partition: 'persist:space-inbox' })
    expect(by.s1).toMatchObject({ profileId: school.id, partition: 'persist:space-s1' })
    expect(by.s2).toMatchObject({ profileId: school.id, partition: 'persist:space-s1' })
    expect(by.ent).toMatchObject({ profileId: 'personal', partition: 'persist:space-inbox' })
    expect(by.res).toMatchObject({ profileId: 'personal', partition: 'persist:space-inbox' })
    // the historic column is kept
    expect((db.raw.prepare("SELECT partition FROM spaces WHERE id='s2'").get() as { partition: string }).partition).toBe('persist:space-s2')

    expect(migrateToProfiles(db.raw, dir, newId)).toBeNull() // idempotent
    expect(snapshot()).toBe(before)
    expect(existsSync(join(parts, 'panels', 'Cookies'))).toBe(true)
    db.close()
  })

  it('no backup for a fresh database; partitionHasData needs a file', () => {
    const db = openDatabase(join(dir, 'lumen.db'))
    expect(readdirSync(dir).some((f) => f.includes('pre-profiles'))).toBe(false)
    expect(migrateToProfiles(db.raw, dir, newId)).toContain('fresh')
    expect(db.raw.prepare('SELECT partition FROM profiles').all()).toEqual([{ partition: FRESH_PERSONAL_PARTITION }])
    db.close()
    mkdirSync(join(dir, 'Partitions', 'a', 'b'), { recursive: true })
    expect(partitionHasData(dir, 'persist:a')).toBe(false)
    writeFileSync(join(dir, 'Partitions', 'a', 'b', 'f'), '1')
    expect(partitionHasData(dir, 'persist:a')).toBe(true)
    expect(backupBeforeProfiles(new BetterSqlite3(':memory:'), ':memory:')).toBeNull()
  })
})

describe('ProfileStore + model', () => {
  const setup = () => {
    const db = openDatabase(':memory:')
    let usage = 0
    const store = new ProfileStore(db.raw, { newId, now: () => 1, usage: () => usage })
    const model = new BrowserModel({}, { now: () => 1, newId, settings: () => DEFAULT_SETTINGS, profiles: { partitionOf: (id) => store.partitionOf(id), defaultId: PERSONAL_PROFILE_ID } })
    return { db, store, model, setUsage: (u: number) => (usage = u) }
  }
  it('Personal exists, create/update/remove rules, panels follow Personal', () => {
    const { store, setUsage } = setup()
    expect(store.list().map((p) => p.id)).toEqual(['personal'])
    expect(store.panelsPartition()).toBe(FRESH_PERSONAL_PARTITION)
    let fired = 0
    store.onChange(() => fired++)
    const p = store.create({ name: ' School ', color: '#112233' })
    expect(p).toMatchObject({ name: 'School', partition: `persist:profile-${p.id}` })
    expect(store.byPartition(p.partition)?.id).toBe(p.id)
    store.update(p.id, { name: 'Classes', color: '#445566' })
    expect(store.get(p.id)).toMatchObject({ name: 'Classes', color: '#445566' })
    expect(() => store.update(p.id, { color: 'red' })).toThrow()
    setUsage(1)
    expect(() => store.remove(p.id)).toThrow()
    setUsage(0)
    expect(() => store.remove('personal')).toThrow()
    store.remove(p.id)
    expect(store.get(p.id)).toBeNull()
    expect(fired).toBe(3)
  })
  it('seeded Spaces use Personal; setSpaceProfile follows; private has none', () => {
    const { store, model } = setup()
    model.seedIfEmpty()
    const inboxSpace = model.ensureInbox()
    expect(inboxSpace.partition).toBe(FRESH_PERSONAL_PARTITION)
    expect(model.spaces.every((s) => s.profileId === 'personal' && s.partition === FRESH_PERSONAL_PARTITION)).toBe(true)
    const school = store.create({ name: 'School' })
    const s = model.spaces[0]!
    expect(model.setSpaceProfile(s.id, school.id)).toBe(true)
    expect(model.getSpace(s.id)).toMatchObject({ profileId: school.id, partition: school.partition })
    expect(model.setSpaceProfile(s.id, school.id)).toBe(false)
    expect(model.profileUsage(school.id)).toBe(1)
    expect(() => model.setSpaceProfile(s.id, 'nope')).toThrow()
    const priv = model.createSpace({ name: 'P', color: '#112233', private: true })
    expect(priv.profileId).toBeUndefined()
    expect(priv.partition.startsWith('persist:')).toBe(false)
    expect(() => model.setSpaceProfile(priv.id, school.id)).toThrow()
  })
  it('persists through the Spaces repo and resolves the effective partition', () => {
    const { db, store, model } = setup()
    model.seedIfEmpty()
    const school = store.create({ name: 'School' })
    const s = model.spaces[0]!
    db.spaces.upsert(s)
    const original = s.partition
    model.setSpaceProfile(s.id, school.id)
    db.spaces.upsert(model.getSpace(s.id)!)
    expect(db.spaces.all().find((x) => x.id === s.id)).toMatchObject({ profileId: school.id, partition: school.partition })
    expect((db.raw.prepare('SELECT partition FROM spaces WHERE id = ?').get(s.id) as { partition: string }).partition).toBe(original)
  })
})
