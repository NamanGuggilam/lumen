import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import BetterSqlite3 from 'better-sqlite3'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MIGRATIONS, runMigrations } from '../../src/main/db/migrations'

test.describe.configure({ mode: 'serial' })

let server: Server
let base = ''
let app: ElectronApplication

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? '/'
    res.setHeader('content-type', 'text/html')
    if (url.startsWith('/set')) {
      res.setHeader('set-cookie', 'sid=abc; Max-Age=3600; Path=/')
      res.end('<title>set</title>set')
    } else if (url.startsWith('/read')) {
      res.end(`<title>cookie:${req.headers.cookie ?? ''}</title>read`)
    } else res.end('<title>other</title>other')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

const launch = async (userData: string) => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: userData, LUMEN_START_URL: 'data:text/html,<title>Home</title>home' },
  })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.win), { timeout: 20_000 }).toBe(true)
}
const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate(
    (_e, a) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
    },
    { src, arg },
  ) as Promise<T>
const title = (tabId: string) => ev<string>(`(w, core) => core.model.getTab(${JSON.stringify(tabId)})?.title ?? ''`)

test('Spaces on Personal share a session; another profile does not; reassigning moves the tabs', async () => {
  await launch(mkdtempSync(join(tmpdir(), 'lumen-profiles-')))
  const ids = await ev<{ a: string; b: string; c: string; school: string; personalPartition: string; schoolPartition: string }>(`(w, core) => {
    const school = core.profiles.create({ name: 'School' })
    const a = core.model.createSpace({ name: 'A', color: '#112233' })
    const b = core.model.createSpace({ name: 'B', color: '#112233' })
    const c = core.model.createSpace({ name: 'C', color: '#112233', profileId: school.id })
    const priv = core.model.createSpace({ name: 'P', color: '#112233', private: true })
    return {
      a: a.id, b: b.id, c: c.id, school: school.id,
      personalPartition: a.partition, schoolPartition: c.partition,
      privProfile: priv.profileId ?? null,
    }
  }`)
  expect(ids.personalPartition).toBe(await ev<string>(`(w, core) => core.profiles.panelsPartition()`))
  expect(ids.schoolPartition).toBe(`persist:profile-${ids.school}`)

  // Space A sets a cookie.
  const setTab = await ev<string>(`(w, core, u) => { core.model.activateSpace(${JSON.stringify(ids.a)}); return core.model.createTab({ spaceId: ${JSON.stringify(ids.a)}, url: u + '/set' }).id }`, base)
  await expect.poll(() => title(setTab), { timeout: 15_000 }).toBe('set')

  // Space B (same profile) sends it back.
  const readB = await ev<string>(`(w, core, u) => { core.model.activateSpace(${JSON.stringify(ids.b)}); return core.model.createTab({ spaceId: ${JSON.stringify(ids.b)}, url: u + '/read' }).id }`, base)
  await expect.poll(() => title(readB), { timeout: 15_000 }).toBe('cookie:sid=abc')

  // Space C (School) does not.
  const readC = await ev<string>(`(w, core, u) => { core.model.activateSpace(${JSON.stringify(ids.c)}); return core.model.createTab({ spaceId: ${JSON.stringify(ids.c)}, url: u + '/read' }).id }`, base)
  await expect.poll(() => title(readC), { timeout: 15_000 }).toBe('cookie:')

  // Same-profile move keeps the live tab (same WebContents); cross-profile move reopens it in the new session.
  const wcId = (id: string) => ev<number | null>(`(w) => w.views.get(${JSON.stringify(id)})?.wc.id ?? null`)
  await ev(`(w, core) => core.model.activateSpace(${JSON.stringify(ids.a)})`)
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(setTab)})`)
  const before = await wcId(setTab)
  expect(before).not.toBeNull()
  await ev(`(w, core) => core.model.moveToSpace(${JSON.stringify(setTab)}, ${JSON.stringify(ids.b)})`)
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(setTab)})`)
  expect(await wcId(setTab)).toBe(before)

  // Reassign B to School: its tabs reload in the School session, which has no cookie.
  await ev(`(w, core) => { core.model.activateSpace(${JSON.stringify(ids.b)}); core.model.activateTab(${JSON.stringify(readB)}) }`)
  expect(await title(readB)).toBe('cookie:sid=abc')
  await ev(`(w, core) => core.model.setSpaceProfile(${JSON.stringify(ids.b)}, ${JSON.stringify(ids.school)})`)
  await expect.poll(() => title(readB), { timeout: 15_000 }).toBe('cookie:')
  expect(await ev<string>(`(w) => w.livePartition.get(${JSON.stringify(readB)})`)).toBe(ids.schoolPartition)
  // setTab moved to B too, so it follows B into School.
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(setTab)})`)
  await expect.poll(() => ev<string>(`(w) => w.livePartition.get(${JSON.stringify(setTab)}) ?? ''`), { timeout: 15_000 }).toBe(ids.schoolPartition)

  // Deleting a profile in use is refused; private Spaces never have one.
  await expect(ev(`(w, core) => core.profiles.remove(${JSON.stringify(ids.school)})`)).rejects.toThrow()
  expect(await ev<string | null>(`(w, core) => core.model.spaces.find((s) => s.private).profileId ?? null`)).toBeNull()
  // The IPC path persists the assignment.
  await ev(`(w, core) => core.flush()`)
  expect(await ev<string>(`(w, core) => core.db.raw.prepare('SELECT profile_id p FROM spaces WHERE id = ?').get(${JSON.stringify(ids.b)}).p`)).toBe(ids.school)
})

test('migration of a v6 userData: owner-like mapping, backup, partition dirs untouched', async () => {
  await app.close()
  const dir = mkdtempSync(join(tmpdir(), 'lumen-migrate-'))
  const raw = new BetterSqlite3(join(dir, 'lumen.db'))
  raw.pragma('journal_mode = WAL')
  runMigrations(raw, MIGRATIONS.filter((m) => m.version <= 6))
  const ins = raw.prepare('INSERT INTO spaces (id, name, color, sort_order, created_at, partition, kind, private) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  ins.run('inbox', 'Inbox', '#6b7f99', 1_000_000, 1, 'persist:space-inbox', 'inbox', 0)
  ins.run('school1', 'School', '#112233', 0, 2, 'persist:space-school1', 'normal', 0)
  ins.run('ent', 'Entertainment', '#112233', 1, 3, 'persist:space-ent', 'normal', 0)
  ins.run('res', 'Research', '#112233', 2, 4, 'persist:space-res', 'normal', 0)
  ins.run('school2', 'School', '#112233', 3, 5, 'persist:space-school2', 'normal', 0)
  raw.pragma('wal_checkpoint(TRUNCATE)')
  raw.close()
  const parts = join(dir, 'Partitions')
  const seed: Record<string, string> = {
    'space-inbox/Cookies': 'inbox-cookies',
    'space-school1/Local Storage/leveldb/000003.log': 'school-data',
    'panels/Cookies': 'old-panels',
  }
  for (const [rel, content] of Object.entries(seed)) {
    mkdirSync(join(parts, rel, '..'), { recursive: true })
    writeFileSync(join(parts, rel), content)
  }
  mkdirSync(join(parts, 'space-ent'), { recursive: true })
  mkdirSync(join(parts, 'space-school2'), { recursive: true })

  await launch(dir)
  const mapped = await ev<{ profiles: { id: string; name: string; partition: string }[]; spaces: Record<string, { profileId?: string; partition: string }> }>(`(w, core) => ({
    profiles: core.profiles.list(),
    spaces: Object.fromEntries(core.model.spaces.map((s) => [s.id, { profileId: s.profileId, partition: s.partition }])),
  })`)
  const school = mapped.profiles.find((p) => p.name === 'School')!
  expect(mapped.profiles.map((p) => p.name)).toEqual(['Personal', 'School'])
  expect(mapped.profiles[0]).toMatchObject({ id: 'personal', partition: 'persist:space-inbox' })
  expect(school.partition).toBe('persist:space-school1')
  expect(mapped.spaces.inbox).toEqual({ profileId: 'personal', partition: 'persist:space-inbox' })
  expect(mapped.spaces.school1).toEqual({ profileId: school.id, partition: 'persist:space-school1' })
  expect(mapped.spaces.school2).toEqual({ profileId: school.id, partition: 'persist:space-school1' })
  expect(mapped.spaces.ent).toEqual({ profileId: 'personal', partition: 'persist:space-inbox' })
  expect(mapped.spaces.res).toEqual({ profileId: 'personal', partition: 'persist:space-inbox' })
  expect(await ev<string>(`(w, core) => core.profiles.panelsPartition()`)).toBe('persist:space-inbox')

  const backups = readdirSync(dir).filter((f) => /^lumen\.db\.pre-profiles-\d+$/.test(f))
  expect(backups).toHaveLength(1)
  const old = new BetterSqlite3(join(dir, backups[0]!), { readonly: true })
  expect(old.pragma('user_version', { simple: true })).toBe(6)
  expect((old.prepare('SELECT COUNT(*) n FROM spaces').get() as { n: number }).n).toBe(5)
  old.close()

  await app.close()
  for (const [rel, content] of Object.entries(seed)) expect(readFileSync(join(parts, rel), 'utf8')).toBe(content)
  expect(readdirSync(parts).sort()).toEqual(expect.arrayContaining(['panels', 'space-ent', 'space-inbox', 'space-school1', 'space-school2']))

  // Second launch: idempotent (no new profile, no second backup).
  await launch(dir)
  expect(await ev<number>(`(w, core) => core.profiles.list().length`)).toBe(2)
  expect(readdirSync(dir).filter((f) => /^lumen\.db\.pre-profiles-\d+$/.test(f))).toHaveLength(1)
})
