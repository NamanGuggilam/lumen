import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Web content must never reach Lumen's privileged bridge (window.browserAPI) or Node/Electron.
 * Runs against a real page loaded in a normal tab view.
 */
const page = `data:text/html,${encodeURIComponent('<title>Untrusted</title><body>untrusted</body>')}`

let app: ElectronApplication

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-sec-')), LUMEN_START_URL: page },
  })
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 })
    .toBe('Untrusted')
})

test.afterAll(async () => {
  await app?.close()
})

/** Evaluate in the tab's page (main world), exactly as a site's own script would. */
const inPage = (js: string) =>
  app.evaluate(async (_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src), js)

test('a web page cannot reach window.browserAPI or any privileged global', async () => {
  const probe = await inPage(`({
    browserAPI: typeof window.browserAPI,
    require: typeof window.require,
    process: typeof window.process,
    module: typeof window.module,
    ipcRenderer: typeof window.ipcRenderer,
    electron: typeof window.electron,
    globalsMentioningLumenOrIpc: Object.getOwnPropertyNames(window).filter((k) => /browserapi|ipc|electron|lumen/i.test(k)),
  })`)
  expect(probe).toEqual({
    browserAPI: 'undefined',
    require: 'undefined',
    process: 'undefined',
    module: 'undefined',
    ipcRenderer: 'undefined',
    electron: 'undefined',
    globalsMentioningLumenOrIpc: [],
  })
})

test('the browser UI renderers do have the bridge (sanity check that the probe can see it)', async () => {
  const hasIt = await app.evaluate(async () =>
    (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript('typeof window.browserAPI'),
  )
  expect(hasIt).toBe('object')
})

test('sandboxed preloads are self-contained (no local chunk requires, which sandboxing forbids)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  const dir = join(process.cwd(), 'out/preload')
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(join(dir, f), 'utf8')
    const requires = [...src.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])
    expect(requires.filter((r) => r !== 'electron'), `${f} requires`).toEqual([])
  }
})

test('the media preload exposes nothing to the page (globals identical to a preload-less view)', async () => {
  const LIST = 'Object.getOwnPropertyNames(window).sort()'
  const withPreload: string[] = await inPage(LIST)
  const bare: string[] = await app.evaluate(async ({ WebContentsView }, [url, list]) => {
    const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition: 'baseline-no-preload' } })
    await v.webContents.loadURL(url)
    const names = await v.webContents.executeJavaScript(list)
    v.webContents.close()
    return names
  }, [page, LIST] as const)
  const extra = withPreload.filter((k) => !bare.includes(k))
  expect(extra).toEqual([])
})

test('with an extension loaded in the profile, a web page still sees exactly the globals of a preload-less page; extension pages have no bridge', async () => {
  const { FIX, fixtureMap } = await import('./helpers/extensions')
  const pid: string = await app.evaluate(() => (globalThis as any).__lumen.core.model.spaces.find((s: any) => !s.private).profileId)
  const ext = await app.evaluate(async ({}, [id, map, p]) => {
    const x = (globalThis as any).__lumen.extensions
    x.useFixtures(map)
    return x.install(id, p)
  }, [FIX.basic, fixtureMap(), pid] as const)
  expect(ext).toEqual({ ok: true })
  // A fresh tab loads after the extension's preload is registered on the session.
  const second = `data:text/html,${encodeURIComponent('<title>Second</title><body>second</body>')}`
  await app.evaluate(({}, url) => (globalThis as any).__lumen.core.model.createTab({ url }), second)
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Second')
  const LIST = 'Object.getOwnPropertyNames(window).sort()'
  const withExt: string[] = await inPage(LIST)
  const bare: string[] = await app.evaluate(async ({ WebContentsView }, [url, list]) => {
    const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition: 'baseline-no-preload-2' } })
    await v.webContents.loadURL(url)
    const names = await v.webContents.executeJavaScript(list)
    v.webContents.close()
    return names
  }, [second, LIST] as const)
  expect(withExt.filter((k) => !bare.includes(k))).toEqual([])
  expect(await inPage(`({ chrome: typeof window.chrome?.runtime, browserAPI: typeof window.browserAPI })`)).toEqual({ chrome: 'undefined', browserAPI: 'undefined' })

  // An extension page shown as a tab: no bridge either.
  await app.evaluate(({}, id) => (globalThis as any).__lumen.core.model.createTab({ url: `chrome-extension://${id}/popup.html` }), FIX.basic)
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused()?.activeLive()?.wc.getURL() ?? ''), { timeout: 20_000 }).toContain('chrome-extension://')
  expect(await inPage('typeof window.browserAPI')).toBe('undefined')
})
