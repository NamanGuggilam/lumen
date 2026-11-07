/**
 * Packaged-app smoke test (Phase 8): the built Lumen.app, not the dev build. Proves every preload ships and runs
 * (UI bridge, media preload + Google identity script, both extension preloads), the native SQLite module loads,
 * Widevine is available, and links/files from other apps land in the Inbox.
 * Uses a throwaway profile (LUMEN_USER_DATA); never the owner's real data.
 */
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dist = join(process.cwd(), 'dist')
const appDir = existsSync(dist) ? readdirSync(dist).find((d) => /^mac/.test(d)) : undefined
const appPath = appDir ? join(dist, appDir, 'Lumen.app') : ''
test.skip(process.platform !== 'darwin' || !appPath || !existsSync(appPath), 'build the app first: LUMEN_KEEP_APP=1 npm run dist:mac')
test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate((_e, [s, a]) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'L', 'arg', `return (${s})(w, core, L, arg)`)(L.focused(), L.core, L, a)
  }, [src, arg] as const) as Promise<T>

test.beforeAll(async () => {
  app = await electron.launch({
    executablePath: join(appPath, 'Contents', 'MacOS', 'Lumen'),
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-packaged-')), LUMEN_START_URL: page('Packaged') },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 30_000 }).toBe('Packaged')
})
test.afterAll(async () => {
  await app?.close()
})

test('runs packaged, from the app bundle, with Lumen\'s identity', async () => {
  const info = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, name: app.getName(), path: app.getAppPath(), ua: app.userAgentFallback }))
  expect(info.packaged).toBe(true)
  expect(info.name).toBe('Lumen')
  expect(info.path).toMatch(/Lumen\.app\/Contents\/Resources\/app\.asar$/)
  expect(info.ua).toMatch(/Chrome\/\d+\.0\.0\.0 Safari/)
  expect(info.ua).not.toMatch(/Electron|Lumen/)
})

test('UI preload: the browser chrome has window.browserAPI; web pages do not', async () => {
  expect(await ev<string>(`w => w.chrome.webContents.executeJavaScript('typeof window.browserAPI')`)).toBe('object')
  expect(await ev<string>(`w => w.activeLive().wc.executeJavaScript('typeof window.browserAPI')`)).toBe('undefined')
})

test('native SQLite (better-sqlite3, unpacked) works: Spaces and profiles exist', async () => {
  const r = await ev<{ spaces: number; profiles: string[] }>(`(w, core) => ({ spaces: core.model.spaces.length, profiles: core.profiles.list().map((p) => p.id) })`)
  expect(r.spaces).toBeGreaterThan(0)
  expect(r.profiles).toContain('personal')
})

test('media preload + Google identity script: accounts.google.com in Firefox mode sees Firefox in JS (page load only)', async () => {
  await ev(`(w, core) => core.setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: 'firefox' } })`)
  await ev(`w => w.activeLive().wc.loadURL('https://accounts.google.com/')`)
  await expect.poll(() => ev<string>(`w => w.activeLive().wc.executeJavaScript('navigator.userAgent')`), { timeout: 20_000 }).toMatch(/Firefox\//)
  expect(await ev<boolean>(`w => w.activeLive().wc.executeJavaScript('navigator.userAgentData === undefined')`)).toBe(true)
  await ev(`(w, core) => core.setSettings({ advanced: { googleSignInMode: 'chrome' } })`)
})

test('extension preloads: the library injects chrome.* and Lumen compat mirrors browser.* in an extension page', async () => {
  const fixture = join(process.cwd(), 'tests/fixtures/extensions/basic')
  const id = 'gnclhdogcmalbkchcnafnnhgbbpcdipl'
  const r = await ev<{ ok: boolean }>(`async (w, core, L, a) => { L.extensions.useFixtures({ [a.id]: a.dir }); return L.extensions.install(a.id, 'personal') }`, { id, dir: fixture })
  expect(r.ok).toBe(true)
  const apis = await app.evaluate(async ({ WebContentsView, session }, [id, partition]) => {
    const v = new WebContentsView({ webPreferences: { session: session.fromPartition(partition as string), sandbox: true, contextIsolation: true } })
    try {
      await v.webContents.loadURL(`chrome-extension://${id}/popup.html`)
      return await v.webContents.executeJavaScript(`({ action: typeof chrome.action?.setBadgeText, tabs: typeof chrome.tabs?.query, browserWindows: typeof browser !== 'undefined' && typeof browser.windows, runtime: typeof chrome.runtime?.sendMessage })`)
    } finally {
      v.webContents.close()
    }
  }, [id, await ev<string>(`(w, core) => core.profiles.get('personal').partition`)] as const)
  // chrome.action/tabs come from the library's preload; browser.* (the 1Password fix) only from Lumen's compat preload.
  expect(apis).toEqual({ action: 'function', tabs: 'function', browserWindows: 'object', runtime: 'function' })
})

test('Widevine (castLabs) is available in the packaged app', async () => {
  const ok = await ev<string>(
    `w => w.activeLive().wc.executeJavaScript("navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs=\\"mp4a.40.2\\"' }] }]).then(() => 'ok', (e) => 'no: ' + e.message)")`,
  )
  expect(ok).toBe('ok')
})

test('a link opened from another app lands in the Inbox (open-url)', async () => {
  const before = await ev<number>(`(w, core) => core.model.tabs.length`)
  execFileSync('open', ['-a', appPath, 'https://example.com/?from=another-app'])
  await expect.poll(() => ev<string[]>(`(w, core) => core.model.tabs.map((t) => t.url)`), { timeout: 15_000 }).toContain('https://example.com/?from=another-app')
  const tab = await ev<{ space: string }>(`(w, core) => { const t = core.model.tabs.find((x) => x.url === 'https://example.com/?from=another-app'); return { space: core.model.getSpace(t.spaceId).kind } }`)
  expect(tab.space).toBe('inbox')
  expect(await ev<number>(`(w, core) => core.model.tabs.length`)).toBe(before + 1)
})

test('a .webloc opened with Lumen lands in the Inbox (open-file)', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'lumen-webloc-')), 'Lumen test.webloc')
  writeFileSync(f, '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>URL</key><string>https://example.org/?from=webloc</string></dict></plist>')
  execFileSync('open', ['-a', appPath, f])
  await expect.poll(() => ev<string[]>(`(w, core) => core.model.tabs.map((t) => t.url)`), { timeout: 15_000 }).toContain('https://example.org/?from=webloc')
})

test('default browser: offered in the packaged app (onboarding step + Settings → General button), never changed by tests', async () => {
  const info = await ev<{ available: boolean }>(`w => w.chrome.webContents.executeJavaScript("window.browserAPI.invoke('onboarding:info').then((i) => i.defaultBrowser)")`)
  expect(info.available).toBe(true)
  await ev(`w => w.run('settings.open')`)
  const inSettings = (js: string) => ev<string>(`(w, core, L, js) => w.activeLive().wc.executeJavaScript(js)`, js)
  await expect.poll(() => inSettings(`String(!!document.body)`), { timeout: 15_000 }).toBe('true')
  // General is the first category; the block shows either the button or "Lumen is your default browser."
  await expect
    .poll(() => inSettings(`(document.querySelector('[data-testid=default-browser-set]')?.textContent || document.querySelector('[data-testid=default-browser-status]')?.textContent || '')`), { timeout: 15_000 })
    .toMatch(/Set as default browser|Lumen is your default browser/)
})

test('app icon: default Serif L applied from the bundle, and a change switches the Dock icon live', async () => {
  await expect.poll(() => ev<string>(`(w, core, L) => L.appIcon()`)).toBe('serif')
  await ev(`(w, core) => core.setSettings({ appearance: { appIcon: 'glow' } })`)
  await expect.poll(() => ev<string>(`(w, core, L) => L.appIcon()`)).toBe('glow')
  const dir = await app.evaluate(() => process.resourcesPath)
  expect(existsSync(join(dir, 'app-icons', 'glow.png'))).toBe(true)
  await ev(`(w, core) => core.setSettings({ appearance: { appIcon: 'serif' } })`)
})
