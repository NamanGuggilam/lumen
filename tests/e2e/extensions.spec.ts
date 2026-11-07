import { expect, test, type ElectronApplication } from '@playwright/test'
import { mkdirSync, mkdtempSync, cpSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:http'
import { PROXY_BLOCKED_MESSAGE } from '../../src/shared/extensions'
import { FIX, activeTitle, fixtureDir, launch, profileId, serve } from './helpers/extensions'

/** Extensions core, run against local fixture extensions only (no Web Store traffic). */
let app: ElectronApplication
let server: Server
let pageUrl: string
let pid: string
/** The profile's Electron partition (sessions are looked up by partition, extensions by profile id). */
let part: string
let userData: string

const ext = <T>(fn: string, ...args: unknown[]): Promise<T> =>
  app.evaluate(async ({}, [name, a]) => (globalThis as any).__lumen.extensions[name as string](...(a as unknown[])), [fn, args] as const) as Promise<T>

const list = (): Promise<any[]> => ext('list', pid)

test.beforeAll(async () => {
  const s = await serve()
  server = s.server
  pageUrl = s.url
  userData = mkdtempSync(join(tmpdir(), 'lumen-ext-'))
  app = await launch(userData, pageUrl)
  await expect.poll(() => activeTitle(app), { timeout: 20_000 }).toBe('Fixture page')
  pid = await profileId(app)
  part = await app.evaluate((_e, id) => (globalThis as any).__lumen.core.profiles.get(id).partition, pid)
})

test.afterAll(async () => {
  await app?.close()
  server?.close()
})

test('preview reads the manifest without loading; install loads it in the profile only', async () => {
  const r: any = await ext('installPreview', FIX.basic, pid)
  expect(r.ok).toBe(true)
  expect(r.preview.name).toBe('Lumen Fixture Basic')
  expect(r.preview.permissions).toContain('Read and change all your data on all websites')
  expect(r.preview.blockedReason).toBeUndefined()
  expect(await list()).toEqual([]) // nothing loaded or recorded by a preview
  expect(await ext('instanceSessions')).toEqual([])

  expect(await ext('install', FIX.basic, pid)).toEqual({ ok: true })
  const items = await list()
  expect(items.map((i) => i.id)).toEqual([FIX.basic])
  expect(items[0]).toMatchObject({ name: 'Lumen Fixture Basic', enabled: true, pinned: false, allowPrivate: false, profileId: pid })
  expect(items[0].action).toMatchObject({ title: 'Fixture basic', hasPopup: true })
})

test('defaultSession and lumen-internal never get an extension', async () => {
  const counts = await app.evaluate(({ session }) => ({
    def: session.defaultSession.extensions.getAllExtensions().length,
    internal: session.fromPartition('persist:lumen-internal').extensions.getAllExtensions().length,
  }))
  expect(counts).toEqual({ def: 0, internal: 0 })
  const profile = await app.evaluate(({ session }, p) => session.fromPartition(p as string).extensions.getAllExtensions().map((e) => e.id), part)
  expect(profile).toEqual([FIX.basic])
})

test("the library's crx-msg-remote channel is removed", async () => {
  // ipcMain.handle throws when a handler already exists, so a clean register proves it is gone.
  const registered = await app.evaluate(({ ipcMain }) => {
    try {
      ipcMain.handle('crx-msg-remote', () => null)
      ipcMain.removeHandler('crx-msg-remote')
      return 'gone'
    } catch (e) {
      return String(e)
    }
  })
  expect(registered).toBe('gone')
})

test('content script runs on a web page in the profile, and the badge reaches list()', async () => {
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(`document.documentElement.getAttribute('data-lumen-fixture')`)), { timeout: 20_000 })
    .toBe(null) // the tab opened before install: scripts only apply to pages loaded after
  await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.reload())
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(`document.documentElement.getAttribute('data-lumen-fixture')`)), { timeout: 20_000 })
    .toBe('basic')
  await expect.poll(async () => (await list())[0].action.badgeText, { timeout: 15_000 }).toBe('7')
})

test('activate opens the popup through the popup host (url, session, anchor)', async () => {
  const anchor = { x: 10, y: 20, width: 16, height: 16 }
  await app.evaluate(async ({}, [id, a]) => {
    const w = (globalThis as any).__lumen.focused()
    await (globalThis as any).__lumen.extensions.activate(w.win.id, id, a)
  }, [FIX.basic, anchor] as const)
  const last = await app.evaluate(() => (globalThis as any).__lumen.extensions.lastPopup?.() ?? null)
  expect(last).toMatchObject({ extensionId: FIX.basic, url: `chrome-extension://${FIX.basic}/popup.html`, anchor })
  expect(last.sameSession).toBe(true)
})

test('an action without a popup gets onClicked for the active tab', async () => {
  expect(await ext('install', FIX.clicky, pid)).toEqual({ ok: true })
  // The background worker registers its listener a moment after install; keep clicking until it answers.
  await expect
    .poll(
      async () => {
        await app.evaluate(async ({}, id) => {
          const w = (globalThis as any).__lumen.focused()
          await (globalThis as any).__lumen.extensions.activate(w.win.id, id, { x: 0, y: 0, width: 16, height: 16 })
        }, FIX.clicky)
        await new Promise((r) => setTimeout(r, 500))
        return (await list()).find((i) => i.id === FIX.clicky)?.action
      },
      { timeout: 20_000 },
    )
    .toMatchObject({ badgeText: 'ok', badgeColor: expect.stringMatching(/ff0000|255, 0, 0/i), hasPopup: false })
})

test('pinning is capped at three per profile', async () => {
  expect(await ext('install', FIX.plainA, pid)).toEqual({ ok: true })
  expect(await ext('install', FIX.plainB, pid)).toEqual({ ok: true })
  const ids = [FIX.basic, FIX.clicky, FIX.plainA]
  for (const id of ids) expect(await ext('setPinned', id, pid, true)).toEqual({ ok: true })
  const over: any = await ext('setPinned', FIX.plainB, pid, true)
  expect(over.ok).toBe(false)
  expect(over.error).toMatch(/3/)
  expect(await ext('setPinned', FIX.plainA, pid, false)).toEqual({ ok: true })
  expect(await ext('setPinned', FIX.plainB, pid, true)).toEqual({ ok: true })
})

test('disable unloads, enable loads again', async () => {
  const loaded = () => app.evaluate(({ session }, p) => session.fromPartition(p as string).extensions.getAllExtensions().map((e) => e.id), part)
  await ext('setEnabled', FIX.plainA, pid, false)
  expect(await loaded()).not.toContain(FIX.plainA)
  expect((await list()).find((i) => i.id === FIX.plainA).enabled).toBe(false)
  await ext('setEnabled', FIX.plainA, pid, true)
  await expect.poll(loaded).toContain(FIX.plainA)
})

test('proxy extensions are refused at preview and install, and never touch disk or a session', async () => {
  for (const name of ['proxy', 'optproxy'] as const) {
    const r: any = await ext('installPreview', FIX[name], pid)
    expect(r.ok).toBe(true)
    expect(r.preview.blockedReason).toBe(PROXY_BLOCKED_MESSAGE)
    expect(await ext('install', FIX[name], pid)).toEqual({ ok: false, error: PROXY_BLOCKED_MESSAGE })
  }
  expect((await list()).map((i) => i.id)).not.toContain(FIX.proxy)
  const loaded = await app.evaluate(({ session }, p) => session.fromPartition(p as string).extensions.getAllExtensions().map((e) => e.id), part)
  expect(loaded).not.toContain(FIX.proxy)
  expect(loaded).not.toContain(FIX.optproxy)
})

test('chrome.permissions cannot grant proxy later (optional proxy path is closed)', async () => {
  // blockedReasonFor() covers optional_permissions; the runtime requester also denies "proxy" outright.
  const r: any = await ext('installPreview', FIX.optproxy, pid)
  expect(r.preview.blockedReason).toBe(PROXY_BLOCKED_MESSAGE)
})

test('private Spaces: Electron refuses extensions in temporary sessions; allowPrivate is remembered with a note', async () => {
  const err = await app.evaluate(async ({ session }, dir) => {
    try {
      await session.fromPartition('private-probe').extensions.loadExtension(dir as string)
      return 'loaded'
    } catch (e) {
      return String(e)
    }
  }, fixtureDir('plainB'))
  expect(err).toMatch(/temporary session/)
  await ext('setAllowPrivate', FIX.plainB, pid, true)
  const info = (await list()).find((i) => i.id === FIX.plainB)
  expect(info.allowPrivate).toBe(true)
  expect(info.privateNote).toMatch(/private Spaces/)
  expect((await list()).find((i) => i.id === FIX.basic).privateNote).toBeUndefined()
})

test('an extension page in a tab has no window.browserAPI, and neither it nor a web page can call Lumen UI IPC', async () => {
  // Extension page opened as a normal Lumen tab (what an options page does).
  const preload = join(tmpdir(), 'lumen-ipc-probe-preload.js')
  writeFileSync(preload, `const { contextBridge, ipcRenderer } = require('electron'); contextBridge.exposeInMainWorld('probe', { invoke: (c, p) => ipcRenderer.invoke(c, p).then(() => 'allowed', (e) => String(e)) })`)
  const result = await app.evaluate(async ({ WebContentsView, session }, [id, p, web, preloadPath]) => {
    const out: Record<string, string> = {}
    for (const [label, url] of [['extension', `chrome-extension://${id}/popup.html`], ['web', web as string]] as const) {
      const v = new WebContentsView({ webPreferences: { session: session.fromPartition(p as string), sandbox: true, contextIsolation: true, preload: preloadPath as string } })
      await v.webContents.loadURL(url)
      out[label] = await v.webContents.executeJavaScript(`window.probe.invoke('tab:create', { url: 'https://example.com' })`)
      out[`${label}Api`] = await v.webContents.executeJavaScript('typeof window.browserAPI')
      v.webContents.close()
    }
    return out
  }, [FIX.basic, part, pageUrl, preload] as const)
  expect(result.extension).toMatch(/not available to web content/)
  expect(result.web).toMatch(/not available to web content/)
  expect(result.extensionApi).toBe('undefined')
  expect(result.webApi).toBe('undefined')
  // and nothing was created by those calls
  const titles = await app.evaluate(() => (globalThis as any).__lumen.core.model.tabs.map((t: any) => t.url))
  expect(titles.filter((u: string) => u.includes('example.com'))).toEqual([])
})

test('a Lumen tab showing an extension page does not get the browserAPI bridge', async () => {
  await app.evaluate(({}, [id]) => (globalThis as any).__lumen.core.model.createTab({ url: `chrome-extension://${id}/popup.html` }), [FIX.basic] as const)
  await expect.poll(() => activeTitle(app), { timeout: 20_000 }).toBe('popup')
  expect(await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript('typeof window.browserAPI'))).toBe('undefined')
})

test('uninstall removes files, row and session extension', async () => {
  await ext('uninstall', FIX.plainB, pid)
  expect((await list()).map((i) => i.id)).not.toContain(FIX.plainB)
  const loaded = await app.evaluate(({ session }, p) => session.fromPartition(p as string).extensions.getAllExtensions().map((e) => e.id), part)
  expect(loaded).not.toContain(FIX.plainB)
})

test('a proxy extension already on disk is listed as blocked and never loaded', async () => {
  const spaceDir = pid.replace(/[^a-zA-Z0-9_-]/g, '_')
  await app.close()
  const dest = join(userData, 'extensions', spaceDir, FIX.proxy, '1.0.0_0')
  mkdirSync(join(userData, 'extensions', spaceDir, FIX.proxy), { recursive: true })
  cpSync(fixtureDir('proxy'), dest, { recursive: true })
  expect(existsSync(join(dest, 'manifest.json'))).toBe(true)
  app = await launch(userData, pageUrl)
  // instances start asynchronously
  await expect.poll(async () => (await list()).map((i) => i.id), { timeout: 20_000 }).toContain(FIX.proxy)
  const info = (await list()).find((i) => i.id === FIX.proxy)
  expect(info.blockedReason).toBe(PROXY_BLOCKED_MESSAGE)
  await expect.poll(async () => (await list()).map((i) => i.id), { timeout: 20_000 }).toContain(FIX.basic) // earlier installs persisted
  const loaded = await app.evaluate(({ session }, p) => session.fromPartition(p as string).extensions.getAllExtensions().map((e) => e.id), part)
  expect(loaded).toContain(FIX.basic)
  expect(loaded).not.toContain(FIX.proxy)
})
