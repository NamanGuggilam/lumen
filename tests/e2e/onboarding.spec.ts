import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import BetterSqlite3 from 'better-sqlite3'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const userData = mkdtempSync(join(tmpdir(), 'lumen-onboarding-'))
const chromeDir = mkdtempSync(join(tmpdir(), 'lumen-fake-vivaldi-')) // the main fixture (Vivaldi)
const otherChromeDir = mkdtempSync(join(tmpdir(), 'lumen-fake-chrome-')) // a second browser, so the picker shows
const page = `data:text/html,${encodeURIComponent('<title>Web</title>web')}`

/** A fake Vivaldi folder (same Chromium format) plus a tiny fake Chrome folder: never the real profiles. */
function makeChromeFixture(): void {
  const chrome = (ms: number) => String((ms + 11_644_473_600_000) * 1000)
  mkdirSync(join(chromeDir, 'Default'))
  mkdirSync(join(chromeDir, 'Profile 1'))
  writeFileSync(join(chromeDir, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Ada' }, 'Profile 1': { name: 'School' } } } }))
  writeFileSync(
    join(chromeDir, 'Default', 'Bookmarks'),
    JSON.stringify({
      roots: {
        bookmark_bar: {
          id: '1',
          type: 'folder',
          name: 'Bookmarks bar',
          children: [
            { id: '2', type: 'url', name: 'Kerr metric', url: 'https://en.wikipedia.org/wiki/Kerr_metric' },
            { id: '3', type: 'folder', name: 'Physics', children: [{ id: '4', type: 'url', name: 'arXiv', url: 'https://arxiv.org/' }] },
          ],
        },
        other: { id: '5', type: 'folder', name: 'Other', children: [] },
        trash: { id: '20', type: 'folder', name: 'Trash', children: [{ id: '21', type: 'url', name: 'Old', url: 'https://old.example/' }] },
      },
    }),
  )
  writeFileSync(join(chromeDir, 'Profile 1', 'Bookmarks'), JSON.stringify({ roots: {} }))
  const h = new BetterSqlite3(join(chromeDir, 'Default', 'History'))
  h.exec(`
    CREATE TABLE urls (id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);
    CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER, transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL);
  `)
  h.prepare('INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time) VALUES (?, ?, ?, ?, ?)').run('https://news.example.com/', 'News', 12, 3, chrome(Date.now() - 3600_000))
  h.prepare('INSERT INTO visits (url, visit_time, transition) VALUES (1, ?, 1)').run(chrome(Date.now() - 3600_000))
  h.close()
  mkdirSync(join(otherChromeDir, 'Default'))
  writeFileSync(join(otherChromeDir, 'Default', 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { id: '1', type: 'folder', children: [{ id: '2', type: 'url', name: 'C', url: 'https://c.example/' }] } } }))
}

async function launch(): Promise<ElectronApplication> {
  const a = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_ONBOARDING: '1', LUMEN_USER_DATA: userData, LUMEN_VIVALDI_DIR: chromeDir, LUMEN_CHROME_DIR: otherChromeDir, LUMEN_START_URL: page },
  })
  await expect.poll(() => a.evaluate(() => (globalThis as any).__lumen?.focused()?.snapshot()?.tabs?.length ?? 0), { timeout: 20_000 }).toBeGreaterThan(0)
  return a
}

test.beforeAll(async () => {
  makeChromeFixture()
  app = await launch()
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const ui = <T>(js: string) => ev<T>(`w => w.activeLive().wc.executeJavaScript(${JSON.stringify(js)})`)
const key = (k: string) =>
  ev(`w => { const wc = w.activeLive().wc; wc.focus(); wc.sendInputEvent({ type: 'keyDown', keyCode: ${JSON.stringify(k)} }); wc.sendInputEvent({ type: 'keyUp', keyCode: ${JSON.stringify(k)} }) }`)
const title = () => ui<string>('document.querySelector("#ob-title")?.textContent ?? ""')
const clickPrimary = () => ui('document.querySelector("[data-primary]").click()')

test('the welcome tab opens on a fresh profile and onboarding is marked shown at once', async () => {
  await expect.poll(() => ev<string>('w => w.activeTab().url'), { timeout: 15_000 }).toBe('lumen://welcome')
  await expect.poll(title, { timeout: 15_000 }).toBe('Welcome to Lumen')
  expect(await ev<boolean>('(w, core) => core.settings.startup.onboardingDone')).toBe(true)
})

test('name: type it and press Enter', async () => {
  await ev('w => w.activeLive().wc.focus()')
  await ev('w => w.activeLive().wc.insertText("Ada")')
  await key('Enter')
  await expect.poll(title).toBe('Bring your things over')
  expect(await ev<string>('(w, core) => core.settings.profile.name')).toBe('Ada')
})

test('import: detects both profiles, imports the chosen one, shows counts', async () => {
  // Browser picker: Vivaldi first and preselected; then its two profiles.
  expect(await ui<string[]>('[...document.querySelectorAll("select")[0].options].map((o) => o.textContent)')).toEqual(['Vivaldi', 'Chrome'])
  expect(await ui<string>('document.querySelectorAll("select")[0].value')).toBe('vivaldi')
  expect(await ui<number>('document.querySelectorAll("select")[1].options.length')).toBe(2)
  // Vivaldi Trash: offered, unticked by default.
  expect(await ui<string>('[...document.querySelectorAll(".ob-check")].map((l) => l.textContent).join("|")')).toContain('Also bring 1 bookmark from Vivaldi’s Trash')
  expect(await ui<boolean>('[...document.querySelectorAll(".ob-check")].find((l) => /Trash/.test(l.textContent)).querySelector("input").checked')).toBe(false)
  expect(await ui<string>('document.querySelector("[data-primary]").textContent')).toBe('Import')
  await clickPrimary()
  await expect.poll(() => ui<string>('document.querySelector(".ob-status")?.textContent ?? ""'), { timeout: 15_000 }).toMatch(/Imported 2 bookmarks in 2 folders and 1 history entry/)
  expect(await ev<unknown>('(w, core) => core.db.bookmarks.count()')).toEqual({ bookmarks: 2, folders: 2 })
  expect(await ev<string[]>(`(w, core) => [...new Set(core.db.raw.prepare('SELECT source FROM bookmarks').all().map((r) => r.source))]`)).toEqual(['vivaldi'])
  expect(await ev<string[]>('(w, core) => core.db.history.topByFrecency(5).map((h) => h.url)')).toEqual(['https://news.example.com/'])
  // bookmarks reach the ⌘T palette index
  const books = await ev<number>('w => w.overlay.webContents.executeJavaScript("window.browserAPI.invoke(\'palette:index\').then((i) => i.bookmarks.length)")')
  expect(books).toBe(2)
  expect(await ui<string>('document.querySelector("[data-primary]").textContent')).toBe('Continue')
  await key('Enter')
  await expect.poll(title).toBe('Your Spaces')
})

test('spaces: rename one (Enter in the field does not advance the step)', async () => {
  await ui('(() => { const i = document.querySelector(".ob-space-name"); i.focus(); i.select() })()')
  await ev('w => w.activeLive().wc.insertText("Astro")')
  await key('Enter')
  await expect.poll(() => ev<string[]>('(w, core) => core.model.spaces.filter((s) => s.kind !== "inbox").map((s) => s.name)')).toContain('Astro')
  expect(await title()).toBe('Your Spaces')
  // the Space holding the welcome page cannot be removed from here
  expect(await ui<boolean>('document.querySelector(".ob-space .icon-btn").disabled')).toBe(true)
  await ui('document.querySelector("[data-primary]").click()')
  await expect.poll(title).toBe('Pick your music')
})

test('music, then Finish; no default-browser step in dev', async () => {
  expect(await ui<string>('document.querySelector(".ob-dots").getAttribute("aria-label")')).toBe('Step 4 of 4')
  await ui('[...document.querySelectorAll(".ob-tile")].find((b) => b.textContent.includes("YouTube Music")).click()')
  // Multi-select: Spotify is on by default; adding YouTube Music keeps both, each as its own panel.
  await expect.poll(() => ev<string[]>('(w, core) => core.settings.panels.musicServices')).toEqual(['spotify', 'youtube-music'])
  await expect
    .poll(() => ev<string[]>('(w) => w.panels.list().filter((d) => d.kind === "music").map((d) => d.title)'))
    .toEqual(['Spotify', 'YouTube Music'])
  // and a second click turns one off again
  await ui('[...document.querySelectorAll(".ob-tile")].find((b) => b.textContent.includes("Spotify")).click()')
  await expect.poll(() => ev<string[]>('(w, core) => core.settings.panels.musicServices')).toEqual(['youtube-music'])
  await ui('[...document.querySelectorAll(".ob-tile")].find((b) => b.textContent.includes("Spotify")).click()')
  expect(await ui<string>('document.querySelector("[data-primary]").textContent')).toBe('Finish')
  expect(await ui<string>('document.body.innerText')).not.toMatch(/default\?/i)
  await key('Enter')
  await expect.poll(() => ev<number>('(w, core) => core.model.tabs.filter((t) => t.url === "lumen://welcome").length')).toBe(0)
  expect(await ev<boolean>('(w, core) => core.settings.startup.onboardingDone')).toBe(true)
  expect(await ev<string>('(w, core) => core.settings.profile.name')).toBe('Ada')
})

test('it does not appear on the next launch', async () => {
  await app.close()
  app = await launch()
  await new Promise((r) => setTimeout(r, 1500))
  expect(await ev<number>('(w, core) => core.model.tabs.filter((t) => t.url === "lumen://welcome").length')).toBe(0)
  expect(await ev<boolean>('(w, core) => core.settings.startup.onboardingDone')).toBe(true)
  expect(await ev<string[]>('(w, core) => core.model.spaces.map((s) => s.name)')).toContain('Astro')
})
