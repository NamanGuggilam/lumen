/**
 * Built-in passwords end to end, with real (trusted) input on a local login page:
 * sign in → "Save password?" → Save (stored encrypted) → revisit → click the field → pick the account → filled.
 * Incognito Spaces are never offered saving. Settings → Passwords lists the login without its password.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
const PW = 'correct-horse-battery-e2e'
let server: Server
let base = ''
let app: ElectronApplication
let userData = ''

const LOGIN = `<!doctype html><title>Login</title><form method="post" action="/done">
<input id="u" name="username" autocomplete="username" style="position:absolute;left:40px;top:40px;width:220px;height:28px">
<input id="p" name="password" type="password" style="position:absolute;left:40px;top:90px;width:220px;height:28px">
<button style="position:absolute;left:40px;top:140px">Sign in</button></form>`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/done')) return void res.setHeader('content-type', 'text/html').end('<title>Done</title>signed in')
    res.setHeader('content-type', 'text/html').end(LOGIN)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  userData = freshUserData('lumen-pw-')
  app = await launchLumen({ userData, startUrl: `${base}/login` })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Login')
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate((_e, a) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
  }, { src, arg }) as Promise<T>
const page = <T>(js: string) => ev<T>(`(w, core, js) => w.activeLive().wc.executeJavaScript(js)`, js)
/** A real click on an element of the active page (trusted focus). */
const click = async (sel: string) => {
  const r = await page<{ x: number; y: number }>(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()`)
  await ev(`(w, core, r) => { const wc = w.activeLive().wc; wc.focus(); wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 }) }`, r)
}
const type = (text: string) => ev(`(w, core, t) => { const wc = w.activeLive().wc; for (const ch of t) wc.sendInputEvent({ type: 'char', keyCode: ch }) }`, text)
const key = (k: string) => ev(`(w, core, k) => { const wc = w.activeLive().wc; wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'char', keyCode: k === 'Enter' ? '\\r' : k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }) }`, k)
const overlay = <T>(js: string) => ev<T>(`(w, core, js) => w.overlay.webContents.executeJavaScript(js)`, js)

test('signing in offers to save; Save stores it encrypted', async () => {
  await click('#u')
  await type('naman-e2e')
  await click('#p')
  await type(PW)
  await key('Enter')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 5000 }).toBe('autofill')
  await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=autofill-save]')?.textContent ?? ''`)).toContain('Save password for 127.0.0.1')
  await overlay(`document.querySelector('[data-testid=autofill-save-btn]').click()`)
  await expect.poll(() => ev<number>('(w, core) => core.passwords.list().length')).toBe(1)
  expect(await ev('(w, core) => core.passwords.list()[0].username')).toBe('naman-e2e')
  // The database holds ciphertext only.
  await ev(`(w, core) => core.db.raw.pragma('wal_checkpoint(TRUNCATE)')`)
  expect(readFileSync(join(userData, 'lumen.db')).includes(Buffer.from(PW))).toBe(false)
})

test('back on the login page, clicking the field offers the account and fills both fields', async () => {
  await ev(`(w, core, u) => w.activeLive().wc.loadURL(u)`, `${base}/login`)
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""')).toBe('Login')
  await click('#u')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 5000 }).toBe('autofill')
  await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=autofill-card]')?.textContent ?? ''`)).toContain('naman-e2e')
  // Typing focus stayed in the page.
  expect(await page<string>('document.activeElement.id')).toBe('u')
  await overlay(`document.querySelector('.af-row').click()`)
  await expect.poll(() => page<string>(`document.querySelector('#p').value`)).toBe(PW)
  expect(await page<string>(`document.querySelector('#u').value`)).toBe('naman-e2e')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).not.toBe('autofill')
})

test('Settings → Passwords lists the login (no password) and a CSV import adds more', async () => {
  const csv = join(userData, 'export.csv')
  writeFileSync(csv, 'name,url,username,password\nGitHub,https://github.com/login,octo,gh-secret\n')
  await app.close()
  app = await launchLumen({ userData, startUrl: `${base}/login`, env: { LUMEN_TEST_PASSWORD_CSV: csv } })
  await ev(`(w) => w.openSettings('passwords')`)
  const settings = () => ev<string>(`(w) => w.activeLive().wc.getURL()`)
  await expect.poll(settings).toContain('settings')
  const s = <T>(js: string) => ev<T>(`(w, core, js) => w.activeLive().wc.executeJavaScript(js)`, js)
  // The test key lives in memory: the login saved before the relaunch can no longer be decrypted, but it is listed.
  await expect.poll(() => s<number>(`document.querySelectorAll('[data-testid=password-row]').length`), { timeout: 10_000 }).toBe(1)
  expect(await s<string>(`document.querySelector('[data-testid=passwords-block]').textContent`)).not.toContain(PW)
  await s(`document.querySelector('[data-testid=passwords-import-csv]').click()`)
  await expect.poll(() => s<string>(`document.querySelector('[data-testid=passwords-import-result]')?.textContent ?? ''`)).toContain('1 added')
  await expect.poll(() => s<number>(`document.querySelectorAll('[data-testid=password-row]').length`)).toBe(2)
})

test('an Incognito Space is never offered saving', async () => {
  await ev(`(w, core, u) => { const sp = core.model.createSpace({ name: 'Inc', color: '#888888', private: true }); core.model.activateSpace(sp.id); core.model.createTab({ spaceId: sp.id, url: u }) }`, `${base}/login`)
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 10_000 }).toBe('Login')
  await expect.poll(() => ev<boolean>('w => !!w.activeLive()?.wc && !w.activeLive().wc.isLoading()')).toBe(true)
  await click('#u')
  await type('someone')
  await click('#p')
  await type('another-secret')
  await key('Enter')
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""')).toBe('Done')
  expect(await ev<string | null>('w => w.overlayHost.kind')).not.toBe('autofill')
  expect(await ev<number>('(w, core) => core.passwords.list().length')).toBe(2)
})
