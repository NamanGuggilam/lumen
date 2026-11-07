import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Phase 5: theme editor (live CSS, export/import/reset) and Do Not Track headers.
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let base = ''
const seen: Record<string, string | undefined>[] = []
const page = `data:text/html,${encodeURIComponent('<title>Web</title>web')}`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ dnt: req.headers['dnt'] as string | undefined, gpc: req.headers['sec-gpc'] as string | undefined })
    res.setHeader('content-type', 'text/html')
    res.end('<title>Local</title>ok')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-theme-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Web')
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const inSettings = <T>(js: string) => ev<T>(`w => w.activeLive().wc.executeJavaScript(${JSON.stringify(js)})`)
const cssVar = (sel: string, name: string) =>
  inSettings<string>(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).getPropertyValue(${JSON.stringify(name)}).trim()`)

test('the Theme block leads Appearance with a light + dark preview', async () => {
  await ev('w => w.run("settings.open")')
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".st-cat, nav button").length'), { timeout: 15_000 }).toBeGreaterThan(5)
  await inSettings(`[...document.querySelectorAll('nav button, .st-cat')].find((b) => b.textContent.trim() === 'Appearance').click()`)
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".tp-window").length')).toBe(2)
  const first = await inSettings<string>('document.querySelector(".st-group .st-row .st-label").textContent')
  expect(first).toBe('Theme')
  // Built-in tokens pass AA: no low-contrast flags.
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".tp-ratio").length')).toBe(6)
  expect(await inSettings<number>('document.querySelectorAll(".tp-ratio-low").length')).toBe(0)
})

test('colour edits apply live to the page and to each preview mode', async () => {
  await inSettings(`window.browserAPI.invoke('settings:set', { patch: { appearance: { accent: '#5b7f6a', colors: { light: { surface: '#fafaf0' }, dark: { surface: '#202421' } } } } })`)
  await expect.poll(() => cssVar('.tp-frame.theme-light', '--surface')).toBe('#fafaf0')
  expect(await cssVar('.tp-frame.theme-dark', '--surface')).toBe('#202421')
  expect(await cssVar('.tp-frame.theme-dark', '--accent')).toBe('#5b7f6a')
  expect(await cssVar('.tp-frame.theme-light', '--accent')).toBe('#5b7f6a')
  // The browser chrome (sidebar renderer) gets it too.
  await expect
    .poll(() => ev<string>(`w => w.chrome.webContents.executeJavaScript("document.getElementById('user-theme')?.textContent ?? ''")`))
    .toContain('--surface: #fafaf0;')
})

test('export → reset → import round-trips the theme', async () => {
  const json = await inSettings<string>(`window.browserAPI.invoke('theme:export', { name: 'Sage' })`)
  expect(JSON.parse(json)).toMatchObject({ format: 'lumen-theme', version: 1, name: 'Sage', accent: '#5b7f6a' })
  await inSettings(`window.browserAPI.invoke('theme:reset')`)
  expect(await ev<string>('(w, core) => core.settings.appearance.colors.dark.surface')).toBe('')
  expect(await ev<string>('(w, core) => core.settings.appearance.accent')).toBe('')
  const r = await inSettings<{ ok: boolean; name?: string }>(`window.browserAPI.invoke('theme:import', { json: ${JSON.stringify(json)} })`)
  expect(r).toEqual({ ok: true, name: 'Sage' })
  expect(await ev<string>('(w, core) => core.settings.appearance.colors.dark.surface')).toBe('#202421')
  const bad = await inSettings<{ ok: boolean; error?: string }>(`window.browserAPI.invoke('theme:import', { json: '{"format":"lumen-theme","version":1,"accent":"red"}' })`)
  expect(bad.ok).toBe(false)
  expect(await ev<string>('(w, core) => core.settings.appearance.accent')).toBe('#5b7f6a') // unchanged
})

test('a colour that fails AA asks "Save anyway?" before saving', async () => {
  const typeHex = (v: string) =>
    inSettings(`(() => {
      const el = document.querySelector('[aria-label="Window colour (light) hex value"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  const prompt = () => inSettings<number>(`document.querySelectorAll('.st-contrast').length`)
  await typeHex('#333333')
  await expect.poll(prompt).toBe(1)
  expect(await inSettings<string>(`document.querySelector('.st-contrast').innerText`)).toContain('Some text may be hard to read. Save anyway?')
  expect(await ev<string>('(w, core) => core.settings.appearance.colors.light.background')).toBe('') // not saved yet
  await inSettings(`[...document.querySelectorAll('.st-contrast button')].find((b) => b.textContent === 'Cancel').click()`)
  await expect.poll(prompt).toBe(0)
  expect(await ev<string>('(w, core) => core.settings.appearance.colors.light.background')).toBe('')
  await typeHex('#333333')
  await expect.poll(prompt).toBe(1)
  await inSettings(`[...document.querySelectorAll('.st-contrast button')].find((b) => b.textContent === 'Save anyway').click()`)
  await expect.poll(() => ev<string>('(w, core) => core.settings.appearance.colors.light.background')).toBe('#333333')
  // A passing colour saves straight away.
  await typeHex('#f0efe8')
  await expect.poll(() => ev<string>('(w, core) => core.settings.appearance.colors.light.background')).toBe('#f0efe8')
  expect(await prompt()).toBe(0)
})

test('Do Not Track: off sends nothing, on sends DNT + Sec-GPC, off again stops', async () => {
  const load = async () => {
    seen.length = 0
    await ev(`w => w.navigate(${JSON.stringify(base + '/?' + Math.random())})`)
    await expect.poll(() => seen.length, { timeout: 10_000 }).toBeGreaterThan(0)
    return seen[0]!
  }
  await ev('(w, core) => core.model.activateTab(core.model.tabs.find((t) => t.title === "Web").id)')
  expect(await load()).toEqual({ dnt: undefined, gpc: undefined })
  await ev('(w, core) => core.setSettings({ privacy: { doNotTrack: true } })')
  expect(await load()).toEqual({ dnt: '1', gpc: '1' })
  await ev('(w, core) => core.setSettings({ privacy: { doNotTrack: false } })')
  expect(await load()).toEqual({ dnt: undefined, gpc: undefined })
})
