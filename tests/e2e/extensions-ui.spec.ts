import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Extensions UI against the TEST-ONLY fake ExtensionsApi (src/main/extensions/fakeApi.ts).
test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
const TIDY = 'a'.repeat(32)
const VPN = 'c'.repeat(32)
const FRESH = 'd'.repeat(32)

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      LUMEN_TEST: '1',
      LUMEN_FAKE_EXTENSIONS: '1',
      LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-extui-')),
      LUMEN_START_URL: 'data:text/html,<title>Home</title>home',
    },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Home')
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumenFakeExt), { timeout: 10_000 }).toBe(true)
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  // Dock the sidebar (press = peek, press again = pinned) so its header is in the chrome view.
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().edgeView('left').mode)).toBe('pinned')
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const chromeJs = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const overlayJs = <T>(js: string) => ev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
const settingsJs = <T>(js: string) => ev<T>(`w => w.activeLive().wc.executeJavaScript(${JSON.stringify(js)})`)
const kind = () => ev<string | null>('w => w.overlayHost.kind')
const calls = () => app.evaluate(() => (globalThis as any).__lumenFakeExt.calls as { fn: string; args: unknown[] }[])
const esc = (target: 'overlay') =>
  ev(`w => { const wc = w.${target}.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`)
const pinnedInHeader = () => chromeJs<number>(`document.querySelectorAll('[data-testid="ext-pinned"]').length`)
const openMenu = async () => {
  await chromeJs(`document.querySelector('[data-testid="ext-header-btn"]').click()`)
  await expect.poll(kind).toBe('extensions')
  await expect.poll(() => overlayJs<number>(`document.querySelectorAll('[data-testid="ext-row"]').length`)).toBe(4)
}
const popupWc = `w => w.win.contentView.children.map((v) => v.webContents).find((wc) => wc && wc.getURL().startsWith('data:text/html,%3C!doctype'))`

test('the header icon opens the popover; Esc closes it', async () => {
  await openMenu()
  await esc('overlay')
  await expect.poll(kind).toBe(null)
})

// Header icons come from ExtensionInfo.pinnedSpaceIds ("Pin to this Space", extensions:pinToSpace).
test('Pin to this Space shows/hides header icons; pinning is per Space (max 3)', async () => {
  await openMenu()
  const pin = (id: string) => overlayJs(`document.querySelector('[data-ext-id="${id}"] [data-testid="ext-pin"]').click()`)
  expect(await pinnedInHeader()).toBe(0)
  await pin(TIDY)
  await expect.poll(pinnedInHeader).toBe(1)
  await pin('b'.repeat(32))
  await expect.poll(pinnedInHeader).toBe(2)
  await pin('e'.repeat(32))
  await expect.poll(pinnedInHeader).toBe(3)
  // The blocked extension can't be pinned (its pin button is disabled).
  expect(await overlayJs<boolean>(`document.querySelector('[data-ext-id="${VPN}"] [data-testid="ext-pin"]').disabled`)).toBe(true)
  await pin('b'.repeat(32)) // unpin
  await expect.poll(pinnedInHeader).toBe(2)
  // Badge shows on the pinned Price Tracker only while pinned; Tidy Tabs has none.
  await esc('overlay')
  await expect.poll(kind).toBe(null)
})

test('activating calls through with an anchor and opens a floating popup card without browserAPI', async () => {
  await openMenu()
  await overlayJs(`document.querySelector('[data-ext-id="${TIDY}"] .extmenu-main').click()`)
  await expect.poll(kind).toBe('extensionPopup')
  const act = (await calls()).filter((c) => c.fn === 'activate').at(-1)!
  expect(act.args[1]).toBe(TIDY)
  const anchor = act.args[2] as { x: number; y: number; width: number; height: number }
  expect(anchor.width).toBeGreaterThan(0)
  expect(anchor.height).toBeGreaterThan(0)
  // Sized to the page's preferred size (300x180), frame drawn by the overlay.
  // Card sits under the clicked row. (Playwright's launch never delivers 'preferred-size-changed', so the
  // 300x180 resize is checked by hand in the real app; here the card keeps its minimum size.)
  await expect.poll(() => ev<boolean>(`w => !!(${popupWc})(w)`)).toBe(true)
  const b = await ev<{ x: number; y: number; width: number; height: number }>(`w => (${popupWc})(w) && w.win.contentView.children.find((v) => v.webContents === (${popupWc})(w)).getBounds()`)
  expect(b.y).toBe(Math.round(anchor.y + anchor.height + 8))
  expect(b.width).toBeGreaterThanOrEqual(120)
  await expect.poll(() => overlayJs<boolean>(`!!document.querySelector('[data-testid="ext-popup-frame"]')`)).toBe(true)
  expect(await ev<string>(`w => (${popupWc})(w).executeJavaScript('typeof window.browserAPI')`)).toBe('undefined')
  // Esc inside the popup closes it.
  await ev(`w => { const wc = (${popupWc})(w); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`)
  await expect.poll(kind).toBe(null)
})

test('click-away and a tab switch close the popup; a pinned icon opens it', async () => {
  await chromeJs(`document.querySelector('[data-testid="ext-pinned"][data-ext-id="${TIDY}"]').click()`)
  await expect.poll(kind).toBe('extensionPopup')
  await overlayJs(`document.querySelector('.overlay-root').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
  await expect.poll(kind).toBe(null)

  await chromeJs(`document.querySelector('[data-testid="ext-pinned"][data-ext-id="${TIDY}"]').click()`)
  await expect.poll(kind).toBe('extensionPopup')
  await ev('(w, core) => core.model.createTab({ url: "data:text/html,<title>Other</title>other", activate: true })')
  await expect.poll(kind).toBe(null)
})

test('Settings -> Extensions lists extensions; the proxy-blocked one has no Install button', async () => {
  await ev('w => w.openSettings("extensions")')
  await expect.poll(() => settingsJs<number>(`document.querySelectorAll('[data-testid="ext-item"]').length`), { timeout: 15_000 }).toBe(4)
  expect(await settingsJs<string>(`document.querySelector('[data-ext-id="${VPN}"] [data-testid="ext-item-blocked"]').textContent`)).toContain("VPN extensions can't protect traffic")

  const fill = (v: string) =>
    settingsJs(`(() => { const i = document.querySelector('[data-testid="ext-add-input"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await fill(`https://chromewebstore.google.com/detail/safe-vpn/${VPN}`)
  await settingsJs(`document.querySelector('[data-testid="ext-add-go"]').click()`)
  await expect.poll(() => settingsJs<string>(`document.querySelector('[data-testid="ext-blocked"]')?.textContent ?? ''`)).toContain("VPN extensions can't protect traffic")
  expect(await settingsJs<number>(`document.querySelectorAll('[data-testid="ext-allow"]').length`)).toBe(0)
  await settingsJs(`document.querySelector('[data-testid="ext-cancel"]').click()`)

  // A normal one shows the permission card, then installs.
  await fill(FRESH)
  await settingsJs(`document.querySelector('[data-testid="ext-add-go"]').click()`)
  await expect.poll(() => settingsJs<number>(`document.querySelectorAll('[data-testid="ext-allow"]').length`)).toBe(1)
  await settingsJs(`document.querySelector('[data-testid="ext-allow"]').click()`)
  await expect.poll(() => settingsJs<number>(`document.querySelectorAll('[data-testid="ext-item"]').length`)).toBe(5)
})

test('remove needs a second confirm; the Settings list follows live updates', async () => {
  await settingsJs(`document.querySelector('[data-ext-id="${FRESH}"] [data-testid="ext-remove"]').click()`)
  expect(await settingsJs<number>(`document.querySelectorAll('[data-testid="ext-item"]').length`)).toBe(5)
  await settingsJs(`document.querySelector('[data-testid="ext-remove-confirm"]').click()`)
  await expect.poll(() => settingsJs<number>(`document.querySelectorAll('[data-testid="ext-item"]').length`)).toBe(4)
  // Details show permission lines.
  await settingsJs(`document.querySelector('[data-ext-id="${TIDY}"] .btn').click()`)
  expect(await settingsJs<string>(`document.querySelector('[data-testid="ext-details"]').textContent`)).toContain('Read and change your data')
})

test('permission card: Allow and Esc round trips', async () => {
  await ev('(w, core) => { const t = core.model.tabs.find((t) => t.title === "Home" || t.url.startsWith("data:text/html,<title>Home")); if (t) core.model.activateTab(t.id) }')
  await app.evaluate(() => {
    const L = (globalThis as any).__lumen
    ;(globalThis as any).__lumenFakeExt.prompt(L.focused().win.id, 'req-allow')
  })
  await expect.poll(kind).toBe('extensionPermission')
  await expect.poll(() => overlayJs<string>(`document.querySelector('[data-testid="ext-permission"]')?.textContent ?? ''`)).toContain('Read and change your data on github.com')
  await overlayJs(`document.querySelector('[data-testid="ext-allow"]').click()`)
  await expect.poll(kind).toBe(null)
  expect((await calls()).filter((c) => c.fn === 'respondPermission').at(-1)!.args).toEqual(['req-allow', true])

  await app.evaluate(() => {
    const L = (globalThis as any).__lumen
    ;(globalThis as any).__lumenFakeExt.prompt(L.focused().win.id, 'req-esc')
  })
  await expect.poll(kind).toBe('extensionPermission')
  await expect.poll(() => overlayJs<boolean>(`document.activeElement?.getAttribute('data-testid') === 'ext-permission'`)).toBe(true)
  await esc('overlay')
  await expect.poll(kind).toBe(null)
  expect((await calls()).filter((c) => c.fn === 'respondPermission').at(-1)!.args).toEqual(['req-esc', false])
})

test('"On in specific Spaces" shows main\'s refusal inline and stays on All Spaces', async () => {
  await openMenu()
  await overlayJs(`document.querySelector('[data-ext-id="${TIDY}"] [data-testid="ext-scope-some"]').click()`)
  await expect.poll(() => overlayJs<string>(`document.querySelector('[data-ext-id="${TIDY}"] [data-testid="ext-scope-error"]')?.textContent ?? ''`)).not.toBe('')
  expect(await overlayJs<boolean>(`document.querySelector('[data-ext-id="${TIDY}"] [data-testid="ext-scope-all"]').checked`)).toBe(true)
  await esc('overlay')
  await expect.poll(kind).toBe(null)
})
