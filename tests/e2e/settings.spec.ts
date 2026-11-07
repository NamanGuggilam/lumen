import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const page = `data:text/html,${encodeURIComponent('<title>Web</title>web')}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-settings-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Web')
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const inSettings = <T>(js: string) => ev<T>(`w => w.activeLive().wc.executeJavaScript(${JSON.stringify(js)})`)

test('⌘, opens lumen://settings as its own tab (and focuses it instead of duplicating)', async () => {
  await ev('w => w.run("settings.open")')
  expect(await ev<string>('w => w.activeTab().url')).toBe('lumen://settings')
  await ev('w => w.run("settings.open")')
  expect(await ev<number>('(w, core) => core.model.tabs.filter((t) => t.url === "lumen://settings").length')).toBe(1)
  await expect.poll(() => inSettings<number>('document.querySelectorAll("[role=tab], nav button, .st-cat").length'), { timeout: 15_000 }).toBeGreaterThan(5)
})

test('the page renders every category and a control change applies live', async () => {
  const text = await inSettings<string>('document.body.innerText')
  for (const c of ['General', 'Appearance', 'Sidebars', 'Tabs', 'Spaces', 'Right panel', 'Shortcuts', 'Privacy', 'Advanced']) expect(text).toContain(c)
  // Same path the page uses: settings:set through its own browserAPI bridge.
  await inSettings(`window.browserAPI.invoke('settings:set', { patch: { appearance: { radius: 14 } } })`)
  expect(await ev<number>('(w, core) => core.settings.appearance.radius')).toBe(14)
  await inSettings(`window.browserAPI.invoke('settings:reset', { path: 'appearance.radius' })`)
  expect(await ev<number>('(w, core) => core.settings.appearance.radius')).toBe(10)
})

test('the open Settings page follows changes made elsewhere (state is pushed to internal tabs)', async () => {
  await ev('(w, core) => core.setSettings({ appearance: { customCSS: "/*from-main*/" } })')
  await expect.poll(() => inSettings<string>(`document.getElementById('user-css')?.textContent ?? ''`)).toBe('/*from-main*/')
  await ev('(w, core) => core.resetSetting("appearance.customCSS")')
  await expect.poll(() => inSettings<string>(`document.getElementById('user-css')?.textContent ?? ''`)).toBe('')
})

test('the privileged settings view cannot navigate to the web', async () => {
  await inSettings(`location.href = 'https://example.com/'`).catch(() => {})
  await new Promise((r) => setTimeout(r, 1500))
  expect(await inSettings<string>('location.protocol')).not.toBe('https:')
  expect(await inSettings<string>('typeof window.browserAPI')).toBe('object') // still our page
  expect(await ev<string>('w => w.activeTab().url')).toBe('lumen://settings')
})

test('typing lumen://settings in a web tab opens the real Settings tab instead', async () => {
  const webTab = await ev<string>('(w, core) => core.model.tabs.find((t) => t.title === "Web").id')
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(webTab)})`)
  await ev('w => w.navigate("lumen://settings")')
  expect(await ev<string>('w => w.activeTab().url')).toBe('lumen://settings')
  // The web tab itself never loaded it (and still has no bridge).
  expect(
    await ev<string>(`(w) => w.views.get(${JSON.stringify(webTab)}).wc.executeJavaScript('typeof window.browserAPI')`),
  ).toBe('undefined')
})
