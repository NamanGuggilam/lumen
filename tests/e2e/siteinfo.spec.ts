import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let server: Server
let base = ''
let adHits = 0

const PAGE = `<!doctype html><title>Ads</title>hello<script src="/blocked-ad-1.js"></script><script src="/blocked-ad-2.js"></script><script src="/ok.js"></script>`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/blocked-ad')) adHits++
    if (req.url === '/') res.setHeader('content-type', 'text/html').end(PAGE)
    else res.setHeader('content-type', 'text/javascript').end('')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-siteinfo-')), LUMEN_START_URL: 'data:text/html,<title>Home</title>home' },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Home')
  // Never fetch real lists: an inline filter list only.
  await app.evaluate(() => (globalThis as any).__lumen.blocker.loadFilters('/blocked-ad'))
  await app.evaluate(({ app }) => app.focus({ steal: true }))
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'blocker', `return (${s})(w, core, blocker)`)(L.focused(), L.core, L.blocker)
  }, src) as Promise<T>
const overlayJs = <T>(js: string) => ev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
const text = (testid: string) => overlayJs<string>(`document.querySelector('[data-testid="${testid}"]')?.textContent ?? ''`)
const exceptions = () => ev<string[]>('(w, core) => core.settings.privacy.adblockExceptions')
const blockedOnPage = () => ev<number>('(w, core, b) => b.blockedOnPage(w.liveOrActive().wc.id)')
const pressEsc = () => ev(`w => { const wc = w.overlay.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`)

test('counts blocked requests per page, and the URL bar popover shows them', async () => {
  await ev(`w => w.navigate(${JSON.stringify(base)})`)
  await expect.poll(blockedOnPage, { timeout: 15_000 }).toBe(2)
  expect(adHits).toBe(0) // blocked before reaching the server

  await ev('w => w.run("urlBar.open")')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('url')
  await overlayJs(`document.querySelector('.urlbar button[aria-label="Site info"]').click()`)
  await expect.poll(() => text('siteinfo-blocked')).toBe('Blocked on this page: 2')
  expect(await text('siteinfo-host')).toBe('127.0.0.1')
  expect(await text('siteinfo-secure')).toBe('Connection is not secure') // plain http
})

test('Esc closes the popover first, then the bar', async () => {
  await pressEsc()
  await expect.poll(() => overlayJs<boolean>(`!!document.querySelector('.siteinfo')`)).toBe(false)
  expect(await ev<string | null>('w => w.overlayHost.kind')).toBe('url')
  await pressEsc()
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)
})

test('the per-site switch adds then removes the exception, reloads, and the count follows', async () => {
  await ev('w => w.openOverlay("siteinfo")') // what the sidebar button does (siteinfo:open)
  await expect.poll(() => text('siteinfo-blocked')).toBe('Blocked on this page: 2')
  expect(await overlayJs<string>(`document.querySelector('[role=switch]').getAttribute('aria-checked')`)).toBe('true')

  await overlayJs(`document.querySelector('[role=switch]').click()`)
  await expect.poll(exceptions).toContain('127.0.0.1')
  await expect.poll(() => text('siteinfo-blocked'), { timeout: 15_000 }).toBe('Blocked on this page: 0')
  expect(await blockedOnPage()).toBe(0)
  expect(adHits).toBeGreaterThanOrEqual(2) // the reload let the "ads" through
  expect(await overlayJs<string>(`document.querySelector('[role=switch]').getAttribute('aria-checked')`)).toBe('false')

  await overlayJs(`document.querySelector('[role=switch]').click()`)
  await expect.poll(exceptions).not.toContain('127.0.0.1')
  await expect.poll(() => text('siteinfo-blocked'), { timeout: 15_000 }).toBe('Blocked on this page: 2')
})

test('"Manage exceptions" opens Settings on Privacy; Esc closes the sidebar-opened popover', async () => {
  await overlayJs(`[...document.querySelectorAll('.siteinfo button')].find((b) => b.textContent === 'Manage exceptions').click()`)
  await expect
    .poll(() => ev<string[]>('(w, core) => core.model.tabs.map((t) => t.url).filter((u) => u.startsWith("lumen://settings"))'))
    .toEqual(['lumen://settings#privacy'])
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)

  await ev('w => w.openOverlay("siteinfo")')
  await expect.poll(() => overlayJs<boolean>(`!!document.querySelector('.siteinfo')`)).toBe(true)
  await pressEsc()
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)
})
