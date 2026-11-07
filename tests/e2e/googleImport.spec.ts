import { expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FIXTURE_PASSWORD, makeBrowserDir } from '../fixtures/googleCookieFixture'
import { freshUserData, launchLumen } from './helpers/launch'

/**
 * Import Google sign-in from a fixture "Vivaldi" dir (synthetic encrypted cookie DB, known password; the real
 * Keychain and real browsers are never touched). No network: accounts.google.com / mail.google.com are served by
 * session.protocol.handle in the tab's own session.
 */
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let mailHits = 0

const MAIL = 'https://mail.google.com/mail/'
const REJECTED = `https://accounts.google.com/v3/signin/rejected?continue=${encodeURIComponent(MAIL)}`

const cookies = [
  { host_key: '.google.com', name: 'SID', value: 'sid-secret', httpOnly: true, samesite: 0 },
  { host_key: 'accounts.google.com', name: '__Host-GAPS', value: 'gaps-secret', httpOnly: true, samesite: 1 },
  { host_key: 'accounts.google.com', name: 'LSID', value: 'lsid-secret', httpOnly: true },
  { host_key: '.youtube.com', name: 'LOGIN_INFO', value: 'yt-secret', httpOnly: true, samesite: 0 },
  { host_key: '.github.com', name: 'user_session', value: 'github-secret' },
  { host_key: '.example.com', name: 'other', value: 'other-secret' },
]

const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate(
    (e, a) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', 'arg', 'electron', `return (${a.src})(w, core, arg, electron)`)(L.focused(), L.core, a.arg, e)
    },
    { src, arg },
  ) as Promise<T>
const invoke = <T>(channel: string, payload?: unknown) =>
  ev<T>(`(w, core, a) => w.chrome.webContents.executeJavaScript('window.browserAPI.invoke(' + JSON.stringify(a.channel) + (a.payload === undefined ? '' : ',' + JSON.stringify(a.payload)) + ')')`, { channel, payload })

/** Cookies of a profile's session, as plain data. */
const cookiesOf = (profileId: string) =>
  ev<{ name: string; domain: string; secure: boolean; httpOnly: boolean; sameSite: string; hostOnly: boolean }[]>(
    `async (w, core, id, electron) => {
      const { session } = electron
      const p = core.profiles.list().find((x) => x.id === id)
      return (await session.fromPartition(p.partition).cookies.get({})).map((c) => ({ name: c.name, domain: c.domain, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, hostOnly: !c.domain.startsWith('.') }))
    }`,
    profileId,
  )

/** Serve the Google fixture pages in the active tab's session (no network). */
const serveFixtures = () =>
  ev(
    `(w) => {
      const { Response } = globalThis
      w.activeLive().wc.session.protocol.handle('https', (req) => {
        const u = new URL(req.url)
        if (u.hostname === 'mail.google.com') globalThis.__mailHits = (globalThis.__mailHits ?? 0) + 1
        const title = u.hostname === 'accounts.google.com' ? 'Rejected' : 'Mail'
        return new Response('<!doctype html><title>' + title + '</title>' + title, { headers: { 'content-type': 'text/html' } })
      })
      return 1
    }`,
  )
const hits = () => app.evaluate(() => (globalThis as any).__mailHits ?? 0)
const toasts = () => ev<{ id: string; kind: string; text: string }[]>(`(w, core) => core.toasts.map((t) => ({ id: t.id, kind: t.kind, text: t.text }))`)

test.beforeAll(async () => {
  const dir = makeBrowserDir(mkdtempSync(join(tmpdir(), 'lumen-gi-vivaldi-')), cookies, { email: 'owner@example.test' })
  app = await launchLumen({
    userData: freshUserData('lumen-gi-'),
    env: { LUMEN_VIVALDI_DIR: dir, LUMEN_TEST_SAFE_STORAGE_PASSWORD: FIXTURE_PASSWORD },
  })
  await serveFixtures()
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
})

test('lists the fixture Vivaldi profile with its account email', async () => {
  const sources = await invoke<{ id: string; profiles: { id: string; email?: string }[] }[]>('googleImport:sources')
  expect(sources.map((s) => s.id)).toEqual(['vivaldi'])
  expect(sources[0]!.profiles).toEqual([{ id: 'Default', name: 'Fixture', email: 'owner@example.test' }])
})

test("'All sites' imports every site's sign-in (e.g. GitHub) into the chosen profile", async () => {
  const work = await ev<{ id: string }>(`(w, core) => core.profiles.create({ name: 'Work' })`)
  const r = await invoke<{ ok: boolean; imported: number }>('googleImport:run', { browser: 'vivaldi', sourceProfile: 'Default', lumenProfileId: work.id, scope: 'all' })
  expect(r.ok).toBe(true)
  const got = await cookiesOf(work.id)
  expect(got.some((c) => /github/.test(c.domain))).toBe(true)
  expect(got.some((c) => c.name === 'SID')).toBe(true)
})

test('imports only Google sign-in cookies into the chosen profile, with correct flags', async () => {
  const school = await ev<{ id: string }>(`(w, core) => core.profiles.create({ name: 'School' })`)
  const r = await invoke<{ ok: boolean; imported: number; email?: string }>('googleImport:run', { browser: 'vivaldi', sourceProfile: 'Default', lumenProfileId: school.id })
  expect(r).toEqual({ ok: true, imported: 4, email: 'owner@example.test' })

  const got = await cookiesOf(school.id)
  expect(got.map((c) => c.name).sort()).toEqual(['LOGIN_INFO', 'LSID', 'SID', '__Host-GAPS'])
  const by = Object.fromEntries(got.map((c) => [c.name, c]))
  expect(by.SID).toMatchObject({ domain: '.google.com', secure: true, httpOnly: true, sameSite: 'no_restriction' })
  expect(by['__Host-GAPS']).toMatchObject({ domain: 'accounts.google.com', hostOnly: true, sameSite: 'lax', secure: true })
  expect(by.LSID!.hostOnly).toBe(true)
  expect(by.LOGIN_INFO).toMatchObject({ domain: '.youtube.com' })
  // Nothing from other sites, and the Personal profile is untouched.
  expect(got.some((c) => /github|example/.test(c.domain))).toBe(false)
  expect((await cookiesOf('personal')).length).toBe(0)
})

test('the block page shows a card; Import imports into the tab’s profile, reloads, and loads the continue URL', async () => {
  await ev(`(w) => w.activeLive().wc.loadURL(${JSON.stringify(MAIL)})`)
  mailHits = await hits()
  await ev(`(w) => w.activeLive().wc.loadURL(${JSON.stringify(REJECTED)})`)
  await expect.poll(async () => (await toasts()).find((t) => t.kind === 'googleImport')?.text ?? '', { timeout: 10_000 }).toBe(
    "Google doesn't allow sign-in here. Import your sign-in from Vivaldi?",
  )
  // Click the real button in the overlay's toast card.
  await expect
    .poll(
      () =>
        ev<boolean>(
          `(w) => w.overlay.webContents.executeJavaScript("(() => { const b = [...document.querySelectorAll('.toast button')].find((x) => x.textContent.trim() === 'Import from Vivaldi'); if (!b) return false; b.click(); return true })()")`,
        ),
      { timeout: 10_000 },
    )
    .toBe(true)
  await expect.poll(async () => (await cookiesOf('personal')).map((c) => c.name).sort(), { timeout: 15_000 }).toEqual(['LOGIN_INFO', 'LSID', 'SID', '__Host-GAPS'])
  await expect.poll(() => ev<string>(`(w) => w.activeLive().wc.getURL()`), { timeout: 15_000 }).toBe(MAIL)
  expect(await hits()).toBeGreaterThan(mailHits)
  expect((await toasts()).some((t) => t.kind === 'googleImport')).toBe(false)
  expect((await toasts()).find((t) => t.id.startsWith('google-import-done'))?.text).toBe('Signed in as owner@example.test')
})

test('Not now dismisses the card without importing', async () => {
  await ev(`(w, core) => { core.dismissToast('google-import-done-' + w.activeTab().id) }`)
  await ev(`(w) => w.activeLive().wc.session.cookies.remove('https://google.com', 'SID')`)
  await ev(`(w) => w.activeLive().wc.loadURL(${JSON.stringify(REJECTED)})`)
  await expect.poll(async () => (await toasts()).some((t) => t.kind === 'googleImport'), { timeout: 10_000 }).toBe(true)
  await invoke('toast:dismiss', { id: (await toasts()).find((t) => t.kind === 'googleImport')!.id })
  expect((await toasts()).some((t) => t.kind === 'googleImport')).toBe(false)
  expect((await cookiesOf('personal')).some((c) => c.name === 'SID')).toBe(false)
})

test('a private Space explains it can’t import and offers no button', async () => {
  const tabId = await ev<string>(
    `(w, core) => {
      const s = core.model.createSpace({ name: 'Secret', color: '#445566', private: true })
      const t = core.model.createTab({ spaceId: s.id, url: 'about:blank' })
      core.model.activateSpace(s.id)
      core.model.activateTab(t.id)
      return t.id
    }`,
  )
  await expect.poll(() => ev<boolean>(`(w) => !!w.views.get(${JSON.stringify(tabId)})`), { timeout: 10_000 }).toBe(true)
  await ev(`(w) => { const wc = w.views.get(${JSON.stringify(tabId)}).wc; wc.session.protocol.handle('https', () => new Response('<title>Rejected</title>', { headers: { 'content-type': 'text/html' } })); return wc.loadURL(${JSON.stringify(REJECTED)}) }`)
  await expect.poll(async () => (await toasts()).find((t) => t.id === `google-import-${tabId}`)?.text ?? '', { timeout: 10_000 }).toMatch(/private Space/)
  expect((await toasts()).find((t) => t.id === `google-import-${tabId}`)!.kind).toBe('info')
})
