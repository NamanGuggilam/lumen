import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })

const COOKIE = 'secret-cookie-value'
const STORAGE = 'secret-ls-value'
const TITLE = 'PrivateOnlyTitle'

let server: Server
let base = ''
let probeCookieHeader: string | undefined
const userData = mkdtempSync(join(tmpdir(), 'lumen-private-'))
let app: ElectronApplication
let partition = ''
let spaceId = ''

/** Every file under userData that mentions something a private Space must never leave behind, plus any private partition dir. */
function leaks(): string[] {
  const out: string[] = []
  const needles = [COOKIE, STORAGE, TITLE, 'private-page', 'private-two'].map((n) => Buffer.from(n))
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (name.includes('space-private')) out.push(`dir:${p}`)
      const st = statSync(p)
      if (st.isDirectory()) walk(p)
      else if (st.size < 64 * 1024 * 1024) {
        const buf = readFileSync(p)
        if (needles.some((n) => buf.includes(n))) out.push(`content:${p}`)
      }
    }
  }
  walk(userData)
  return out
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? '/'
    if (url.startsWith('/probe')) {
      probeCookieHeader = req.headers.cookie
      res.setHeader('content-type', 'text/html').end('<title>probe</title>probe')
    } else if (url.startsWith('/private-')) {
      res.setHeader('set-cookie', `pc=${COOKIE}; Max-Age=3600; Path=/`)
      res.setHeader('content-type', 'text/html').end(`<title>${TITLE}</title>private<script>localStorage.setItem('k','${STORAGE}')</script>`)
    } else {
      res.setHeader('content-type', 'text/html').end('<title>NormalPage</title>normal')
    }
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

const launch = async () => {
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

/** Load a page in a hidden window on the given partition and report what that session holds. */
const probe = (part: string) =>
  app.evaluate(
    async ({ BrowserWindow }, a) => {
      const win = new BrowserWindow({ show: false, webPreferences: { partition: a.part } })
      await win.loadURL(`${a.base}/probe`)
      const r = await win.webContents.executeJavaScript('({ cookie: document.cookie, ls: localStorage.getItem("k") })')
      win.destroy()
      return r as { cookie: string; ls: string | null }
    },
    { part, base },
  )

test('a private Space leaves nothing in SQLite while it is open', async () => {
  await launch()
  // Control: a normal tab is recorded (so the assertions below are not vacuous).
  await ev(`(w, core, u) => { core.model.createTab({ url: u + '/normal' }) }`, base)
  await expect.poll(() => ev<number>(`(w, core) => core.db.raw.prepare("SELECT COUNT(*) n FROM history WHERE url LIKE '%/normal'").get().n`), { timeout: 15_000 }).toBe(1)

  const made = await ev<{ id: string; partition: string }>(`(w, core, u) => {
    const s = core.model.createSpace({ name: 'Secret', color: '#445566', private: true })
    core.model.activateSpace(s.id)
    return { id: s.id, partition: s.partition }
  }`)
  spaceId = made.id
  partition = made.partition
  expect(partition.startsWith('persist:')).toBe(false)

  const a = await ev<string>(`(w, core, u) => core.model.createTab({ spaceId: ${JSON.stringify(spaceId)}, url: u + '/private-page' }).id`, base)
  await expect.poll(() => ev<string>(`(w, core) => core.model.getTab(${JSON.stringify(a)})?.title ?? ''`), { timeout: 15_000 }).toBe(TITLE)
  const b = await ev<string>(`(w, core, u) => core.model.createTab({ spaceId: ${JSON.stringify(spaceId)}, url: u + '/private-two', activate: false }).id`, base)

  // The private session really holds the cookie and storage now.
  const cookies = await app.evaluate(async ({ session }, p) => (await session.fromPartition(p).cookies.get({})).map((c) => c.value), partition)
  expect(cookies).toContain(COOKIE)

  // Done one tab, close the other, then flush: nothing may reach SQLite.
  await ev(`(w, core) => { core.archiveNow([${JSON.stringify(a)}]); core.closeNow(${JSON.stringify(b)}); core.flush() }`)
  const db = await ev<Record<string, number>>(`(w, core) => {
    const n = (sql, ...p) => core.db.raw.prepare(sql).get(...p).n
    const id = ${JSON.stringify(spaceId)}
    return {
      history: n("SELECT COUNT(*) n FROM history WHERE url LIKE '%private-%' OR title LIKE '%PrivateOnly%'"),
      visits: n("SELECT COUNT(*) n FROM visits v JOIN history h ON h.id = v.history_id WHERE h.url LIKE '%private-%'"),
      tabs: n('SELECT COUNT(*) n FROM tabs WHERE space_id = ?', id),
      spaces: n('SELECT COUNT(*) n FROM spaces WHERE id = ? OR private = 1', id),
      archived: n('SELECT COUNT(*) n FROM archived_tabs WHERE space_id = ?', id),
      closedStack: core.db.kv.getClosedStack().filter((t) => t.spaceId === id).length,
      session: JSON.stringify(core.db.kv.getWindowSession()).includes(id) ? 1 : 0,
    }
  }`)
  expect(db).toEqual({ history: 0, visits: 0, tabs: 0, spaces: 0, archived: 0, closedStack: 0, session: 0 })

  // Done / closed tabs are still restorable in this session (in memory), and never listed for the palette (SQLite-backed).
  expect(await ev<string[]>(`(w, core) => core.listArchive().map((x) => x.id)`)).toContain(a)
  expect(await ev<number>(`(w, core) => core.db.archived.list({ limit: 100 }).length`)).toBe(0)
})

test('closing the private Space wipes its cookies, storage and Done list; no files on disk', async () => {
  await ev(`(w, core) => core.deleteSpace(${JSON.stringify(spaceId)})`)
  expect(await ev<string[]>(`(w, core) => core.listArchive().map((x) => x.id)`)).toEqual([])
  await expect
    .poll(() => app.evaluate(async ({ session }, p) => (await session.fromPartition(p).cookies.get({})).length, partition), { timeout: 10_000 })
    .toBe(0)

  // A fresh page on the same partition sees no cookie (the server saw none) and no localStorage.
  probeCookieHeader = 'unset'
  const seen = await probe(partition)
  expect(probeCookieHeader).toBeUndefined()
  expect(seen).toEqual({ cookie: '', ls: null })

  // The in-memory partition has no storage path, and no file anywhere under userData mentions the Space.
  expect(await app.evaluate(({ session }, p) => session.fromPartition(p).storagePath ?? null, partition)).toBeNull()
  await ev(`(w, core) => core.flush()`)
  expect(leaks().filter((l) => l.startsWith('dir:'))).toEqual([])
})

test('after an app restart with the same user data: still nothing', async () => {
  await app.close()
  await launch()

  const left = await ev<Record<string, number>>(`(w, core) => {
    const n = (sql, ...p) => core.db.raw.prepare(sql).get(...p).n
    const id = ${JSON.stringify(spaceId)}
    return {
      history: n("SELECT COUNT(*) n FROM history WHERE url LIKE '%private-%'"),
      tabs: n('SELECT COUNT(*) n FROM tabs WHERE space_id = ?', id),
      privateSpaces: n('SELECT COUNT(*) n FROM spaces WHERE private = 1'),
      archived: n('SELECT COUNT(*) n FROM archived_tabs WHERE space_id = ?', id),
      modelPrivate: core.model.spaces.filter((s) => s.private).length,
      normalHistory: n("SELECT COUNT(*) n FROM history WHERE url LIKE '%/normal'"),
    }
  }`)
  expect(left).toEqual({ history: 0, tabs: 0, privateSpaces: 0, archived: 0, modelPrivate: 0, normalHistory: 1 })

  probeCookieHeader = 'unset'
  expect(await probe(partition)).toEqual({ cookie: '', ls: null })
  expect(probeCookieHeader).toBeUndefined()

  await app.close()
  // Every byte under userData (SQLite + WAL, Chromium profile dirs): none of the private values, no private partition dir.
  expect(leaks()).toEqual([])
})
