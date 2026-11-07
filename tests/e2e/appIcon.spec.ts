/** Settings → Appearance → App icon: live Dock icon switch, remembered across restarts, applied on launch. */
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.skip(process.platform !== 'darwin', 'the Dock is macOS-only')
test.describe.configure({ mode: 'serial' })
const userData = mkdtempSync(join(tmpdir(), 'lumen-appicon-'))
let app: ElectronApplication
const launch = async () => {
  const a = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: userData, LUMEN_START_URL: 'data:text/html,<title>Icon</title>x' } })
  // A relaunch restores the session (the Settings tab may be active), so wait for the window, not a title.
  await expect.poll(() => a.evaluate(() => !!(globalThis as any).__lumen?.focused()?.activeTab()), { timeout: 20_000 }).toBe(true)
  return a
}
const current = () => app.evaluate(() => (globalThis as any).__lumen.appIcon())
const inSettings = <T>(js: string) => app.evaluate((_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src), js) as Promise<T>

test.afterAll(async () => {
  await app?.close()
})

test('launch applies the default (Serif L, C) to the Dock', async () => {
  app = await launch()
  await expect.poll(current).toBe('serif')
})

test('picking a preview in Settings → Appearance switches the Dock icon live', async () => {
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('settings.open'))
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".st-cat, nav button").length'), { timeout: 15_000 }).toBeGreaterThan(5)
  await inSettings(`[...document.querySelectorAll('nav button, .st-cat')].find((b) => b.textContent.trim() === 'Appearance').click()`)
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".st-appicon").length')).toBe(3)
  // previews actually load
  await expect.poll(() => inSettings<boolean>(`[...document.querySelectorAll('.st-appicon img')].every((i) => i.complete && i.naturalWidth > 0)`)).toBe(true)
  await inSettings(`document.querySelector('.st-appicon[data-icon=glow]').click()`)
  await expect.poll(current).toBe('glow')
  expect(await app.evaluate(() => (globalThis as any).__lumen.core.settings.appearance.appIcon)).toBe('glow')
  expect(await inSettings<string>(`document.querySelector('.st-appicon[aria-checked=true]').dataset.icon`)).toBe('glow')
  await inSettings(`document.querySelector('.st-appicon[data-icon=card]').click()`)
  await expect.poll(current).toBe('card')
})

test('the choice survives a restart and is applied on launch', async () => {
  await app.close()
  app = await launch()
  await expect.poll(current).toBe('card')
})
