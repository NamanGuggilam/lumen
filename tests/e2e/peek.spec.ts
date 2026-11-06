import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let port = 0
// 127.0.0.1 and localhost are different sites, so a link between them is "leaving the site".
const A = () => `http://127.0.0.1:${port}`
const B = () => `http://localhost:${port}`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const name = (req.url ?? '/').slice(1) || 'home'
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(`<title>${name}</title><body>${name} <a id="out" href="${B()}/elsewhere">out</a> <a id="in" href="${A()}/inside">in</a></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-peek-')), LUMEN_START_URL: `${A()}/opener` },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('opener')
})
test.afterAll(async () => {
  await app?.close()
  server?.closeAllConnections()
  server?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const click = (id: string) => ev(`w => w.activeLive().wc.executeJavaScript('document.getElementById(${JSON.stringify(id)}).click()', true)`) // userGesture, like a real click
const peekState = () => ev<any>('w => w.peek.state()')

test('a same-site link in a locked tab navigates normally (no Peek)', async () => {
  await ev('(w, core) => core.model.lockTab(w.activeTab().id)')
  await click('in')
  await expect.poll(() => ev<string>('w => w.activeLive().wc.getURL()')).toContain('/inside')
  expect(await peekState()).toBeNull()
  await ev('w => w.activeLive().back()')
  await expect.poll(() => ev<string>('w => w.activeLive().wc.getURL()')).toContain('/opener')
})

test('leaving the site from a locked tab opens Peek; the locked page stays put', async () => {
  await click('out')
  await expect.poll(async () => (await peekState())?.url ?? '').toContain('localhost')
  await expect.poll(async () => (await peekState())?.title ?? '').toBe('elsewhere')
  expect(await ev<string>('w => w.activeLive().wc.getURL()')).toContain('/opener')
  expect(await ev<string | null>('w => w.overlayHost.kind')).toBe('peek')
  // Native order: the Peek page sits above the overlay (scrim + control bar) so it stays interactive.
  expect(await ev<boolean>('w => { const c = w.win.contentView.children; return c.indexOf(w.peek.view()) > c.indexOf(w.overlay) }')).toBe(true)
  // The card is centred inside the page area with the bar above it.
  const s = await peekState()
  const content = await ev<any>('w => w.contentRect')
  expect(s.cardRect.x).toBeGreaterThan(content.x)
  expect(s.barRect.y + s.barRect.height).toBeLessThanOrEqual(s.cardRect.y)
  // The overlay renders the frame from the snapshot.
  await expect.poll(() => ev<boolean>('w => w.overlay.webContents.executeJavaScript("!!document.querySelector(\\".peek-bar\\")")')).toBe(true)
  // The Peek page gets no privileged bridge either.
  expect(await ev<string>('w => w.peek.webContents().executeJavaScript("typeof window.browserAPI")')).toBe('undefined')
})

test('Esc in the Peek page closes it (animated), and the overlay goes away', async () => {
  await ev(`w => { const wc = w.peek.webContents(); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`)
  await expect.poll(async () => (await peekState())?.phase ?? 'gone').not.toBe('open')
  await expect.poll(peekState).toBeNull()
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
  expect(await ev<number>('w => w.win.contentView.children.filter((v) => v.constructor.name === "WebContentsView").length')).toBeGreaterThan(0)
})

test('⌘↩ (peek.expand) promotes the same WebContents into a tab right after the opener, no reload', async () => {
  await click('out')
  await expect.poll(async () => (await peekState())?.title ?? '').toBe('elsewhere')
  const wcId = await ev<number>('w => w.peek.webContents().id')
  const before = await ev<number>('(w, core) => core.model.tabs.length')
  await ev('w => w.run("peek.expand")')
  await expect.poll(peekState).toBeNull()
  expect(await ev<number>('(w, core) => core.model.tabs.length')).toBe(before + 1)
  expect(await ev<string>('w => w.activeTab().url')).toContain('localhost')
  expect(await ev<number>('w => w.activeLive().wc.id')).toBe(wcId) // adopted, not recreated
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
  // Still exactly one shortcut wiring: ⌘W on the adopted tab archives just that tab.
  const id = await ev<string>('w => w.activeTab().id')
  await ev('w => w.run("tab.close")')
  expect(await ev<boolean>(`(w, core) => !!core.model.getTab(${JSON.stringify(id)})`)).toBe(false)
})

test('switching tabs dismisses an open Peek', async () => {
  const opener = await ev<string>('(w, core) => core.model.tabs.find((t) => t.title === "opener").id')
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(opener)})`)
  await click('out')
  await expect.poll(async () => (await peekState())?.url ?? '').toContain('localhost')
  await ev(`(w, core) => core.model.createTab({ url: ${JSON.stringify(`${A()}/other`)} })`)
  await expect.poll(peekState).toBeNull()
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
})

test('Peek is off for unlocked tabs by default (plain navigation)', async () => {
  await click('out')
  await expect.poll(() => ev<string>('w => w.activeLive().wc.getURL()')).toContain('localhost')
  expect(await peekState()).toBeNull()
})
