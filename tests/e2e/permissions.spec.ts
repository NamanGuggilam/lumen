import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let server: Server
let origin = ''

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Site</title>site')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-perm-')), LUMEN_START_URL: `${origin}/` },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Site')
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>

/** Run in the page's main world, as a site's own script would. */
const inPage = (js: string) => app.evaluate(async (_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src, true), js)
/** Run inside the overlay renderer. */
const inOverlay = (js: string) => app.evaluate(async (_e, src) => (globalThis as any).__lumen.focused().overlay.webContents.executeJavaScript(src), js)

const promptKind = () => ev<string | null>('w => w.overlayHost.kind')
const stored = () => ev<{ origin: string; permission: string; decision: string }[]>(`(w, core) => core.db.raw.prepare('SELECT origin, permission, decision FROM site_permissions').all()`)

/** Start a request in the page without awaiting it; the result lands in window.__r. */
const request = (name: string, js: string) => inPage(`window.__r = window.__r || {}; (${js}).then((v) => (window.__r[${JSON.stringify(name)}] = v), (e) => (window.__r[${JSON.stringify(name)}] = 'error:' + e.code)); 0`)
const result = (name: string) => inPage(`window.__r && window.__r[${JSON.stringify(name)}]`)

const NOTIFY = 'Notification.requestPermission()'
const GEO = `new Promise((res, rej) => navigator.geolocation.getCurrentPosition(() => res('position'), (e) => rej(e)))`

async function expectPrompt() {
  await expect.poll(promptKind, { timeout: 10_000 }).toBe('permission')
  await expect.poll(() => inOverlay(`document.querySelector('.perm .perm-origin')?.textContent ?? ''`)).toBe(origin)
}
const click = (cls: string) => inOverlay(`document.querySelector('.perm ${cls}').click()`)

test('a request shows an overlay prompt with the site origin, and Block denies it', async () => {
  await request('n1', NOTIFY)
  await expectPrompt()
  expect(await inOverlay(`document.querySelector('.perm-remember') !== null`)).toBe(true)
  await click('.btn-secondary')
  await expect.poll(() => result('n1')).toBe('denied')
  await expect.poll(promptKind).toBeNull()
  expect(await stored()).toEqual([])
})

test('with no answer nothing is granted; navigating away dismisses and denies', async () => {
  await request('g1', GEO)
  await expectPrompt()
  await new Promise((r) => setTimeout(r, 1200))
  expect(await result('g1')).toBeUndefined() // still pending, not granted
  expect(await inPage('Notification.permission')).not.toBe('granted')
  await ev(`w => w.liveOrActive().wc.loadURL(${JSON.stringify(origin + '/other')})`)
  await expect.poll(promptKind).toBeNull()
  expect(await stored()).toEqual([])
})

test('Esc blocks for this time only', async () => {
  await request('n2', NOTIFY)
  await expectPrompt()
  await inOverlay(`document.querySelector('.perm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await expect.poll(() => result('n2')).toBe('denied')
  await expect.poll(promptKind).toBeNull()
  expect(await stored()).toEqual([])
})

test('prompts are per tab: another tab is unaffected and the prompt returns with its tab', async () => {
  await request('n3', NOTIFY)
  await expectPrompt()
  const pageTab = await ev<string>('w => w.activeTab().id')
  const other = await ev<string>(`(w, core) => core.model.createTab({ url: 'data:text/html,other', activate: true }).id`)
  await expect.poll(promptKind).toBeNull() // the other tab shows no prompt and nothing blocks it
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(pageTab)})`)
  await expectPrompt()
  await click('.btn-secondary')
  await expect.poll(() => result('n3')).toBe('denied')
  await ev(`(w, core) => core.model.closeTab?.(${JSON.stringify(other)})`)
})

test('Allow + Remember is stored and reused without a prompt; check handler agrees', async () => {
  await request('n4', NOTIFY)
  await expectPrompt()
  await inOverlay(`document.querySelector('.perm-remember input').click()`)
  await click('.btn-primary')
  await expect.poll(() => result('n4')).toBe('granted')
  expect(await stored()).toEqual([{ origin, permission: 'notifications', decision: 'allow' }])
  expect(await inPage('Notification.permission')).toBe('granted')
  // second request: no prompt at all
  await request('n5', NOTIFY)
  await expect.poll(() => result('n5')).toBe('granted')
  expect(await promptKind()).toBeNull()
})

test('a remembered Block denies silently; Allow without Remember asks again', async () => {
  await ev(`(w, core) => core.db.raw.prepare("INSERT OR REPLACE INTO site_permissions VALUES (?, 'geolocation', 'deny', 1)").run(${JSON.stringify(origin)})`)
  await request('g2', GEO)
  await expect.poll(() => result('g2')).toBe('error:1') // PERMISSION_DENIED
  expect(await promptKind()).toBeNull()
  await ev(`(w, core) => core.db.raw.prepare("DELETE FROM site_permissions WHERE permission = 'geolocation'").run()`)
  await request('g3', GEO)
  await expectPrompt()
  await click('.btn-primary') // Allow, not remembered
  // (the position lookup itself may hang without a location provider; the prompt closing is the point)
  await expect.poll(promptKind).toBeNull()
  expect((await stored()).some((r) => r.permission === 'geolocation')).toBe(false)
})

test('permissions:list / set / remove / clear manage remembered decisions', async () => {
  const call = (ch: string, payload?: unknown) =>
    app.evaluate(
      async (_e, a) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(`window.browserAPI.invoke(${JSON.stringify(a.ch)}, ${JSON.stringify(a.payload)})`),
      { ch, payload },
    )
  expect(((await call('permissions:list')) as unknown[]).length).toBe(1)
  await call('permissions:set', { origin, permission: 'notifications', decision: 'deny' })
  expect(((await call('permissions:list')) as { decision: string }[])[0]!.decision).toBe('deny')
  await call('permissions:remove', { origin, permission: 'notifications' })
  expect((await call('permissions:list')) as unknown[]).toEqual([])
  await call('permissions:set', { origin, permission: 'camera', decision: 'allow' })
  await call('permissions:clear')
  expect((await call('permissions:list')) as unknown[]).toEqual([])
})

test('a prompt raised while the overlay page is (re)loading is shown, not silently blocked', async () => {
  await request('n9', NOTIFY)
  await expectPrompt()
  // Reload the overlay renderer mid-prompt (what crash recovery does, and what launch looks like).
  await ev('w => w.overlay.webContents.reload()')
  await new Promise((r) => setTimeout(r, 300))
  await expectPrompt()
  expect(await result('n9')).toBeUndefined() // still waiting for the user, not auto-blocked
  await click('.btn-secondary')
  await expect.poll(() => result('n9')).toBe('denied')
})

test('notifications: Allow makes permission + permissions.query "granted" and a site can create a Notification', async () => {
  await ev(`(w, core) => core.db.raw.prepare("DELETE FROM site_permissions").run()`)
  await request('n10', NOTIFY)
  await expectPrompt()
  await inOverlay(`document.querySelector('.perm-remember input').click()`)
  await click('.btn-primary')
  await expect.poll(() => result('n10')).toBe('granted')
  expect(await inPage('Notification.permission')).toBe('granted')
  expect(await inPage(`navigator.permissions.query({ name: 'notifications' }).then((s) => s.state)`)).toBe('granted')
  // Electron hands web notifications to the OS presenter; OS delivery is not observable (macOS refuses an
  // unsigned dev build). Creating one must not throw or error the page.
  const created = await inPage(`new Promise((res) => { try { const n = new Notification('Lumen test'); n.onerror = () => res('error'); setTimeout(() => res('ok'), 300) } catch (e) { res('throw ' + e) } })`)
  expect(created).toBe('ok')
})
