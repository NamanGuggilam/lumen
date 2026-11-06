import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-palette-')), LUMEN_START_URL: page('Home') },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Home')
  // 10,000 history rows (real DB writes) + a few tabs, so ranking runs against a realistic index.
  await app.evaluate(() => {
    const { core } = (globalThis as any).__lumen
    const words = ['react', 'kerr', 'newman', 'orbit', 'github', 'arxiv', 'notion', 'physics', 'docs', 'mail', 'calendar', 'music']
    const t0 = Date.now() - 30 * 86_400_000
    core.db.raw.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        const a = words[i % words.length]
        const b = words[(i * 7) % words.length]
        core.db.history.recordVisit({ url: `https://${a}${i % 97}.example.com/${b}/${i}`, title: `${a} ${b} page ${i}`, typed: i % 13 === 0, at: t0 + i * 60_000 })
      }
    })()
    core.historyChanged()
    core.model.createTab({ url: 'https://github.com/', activate: false })
  })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await app.evaluate(() => (globalThis as any).__lumen.focused().win.focus())
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const overlayJs = <T>(js: string) => ev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
const type = (text: string) => ev(`w => { for (const ch of ${JSON.stringify(text)}) { w.overlay.webContents.sendInputEvent({ type: 'char', keyCode: ch }) } }`)
const key = (code: string) =>
  ev(`w => { const wc = w.overlay.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: ${JSON.stringify(code)} }); ${code === 'Return' ? "wc.sendInputEvent({ type: 'char', keyCode: '\\\\r' });" : ''} wc.sendInputEvent({ type: 'keyUp', keyCode: ${JSON.stringify(code)} }) }`)
// Section headers are the caps labels (CSS uppercases them; textContent keeps the source casing).
const sectionTitles = () => overlayJs<string[]>(`[...document.querySelectorAll('.pal-head')].map((h) => h.firstChild?.textContent?.trim() ?? '')`)

async function openPalette() {
  await ev('w => { w.metrics.lastOpenToPaintMs = -1; w.run("tab.new") }')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('palette')
  await expect.poll(() => ev<number>('w => w.metrics.lastOpenToPaintMs')).toBeGreaterThan(0)
  await expect.poll(() => overlayJs<boolean>('!!document.querySelector("[role=combobox]") && document.activeElement === document.querySelector("[role=combobox]")')).toBe(true)
}

test('⌘T opens the palette in under 100ms (median of 7)', async () => {
  const samples: number[] = []
  for (let i = 0; i < 7; i++) {
    await openPalette()
    samples.push(await ev<number>('w => w.metrics.lastOpenToPaintMs'))
    await key('Escape')
    await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
  }
  samples.sort((a, b) => a - b)
  console.log(`[perf] palette open→paint ms: ${samples.map((s) => s.toFixed(1)).join(', ')} (median ${samples[3]!.toFixed(1)})`)
  expect(samples[3]!).toBeLessThan(100)
})

test('local results update in under 16ms per keystroke with 10,000 history entries', async () => {
  await openPalette()
  await expect.poll(() => overlayJs<number>('document.querySelectorAll("[role=option]").length')).toBeGreaterThan(0) // index arrived
  // Measure keydown → DOM updated (synchronous rank + React commit), in the overlay itself.
  await overlayJs(`(() => {
    window.__ks = []
    const list = () => document.querySelector('[role=listbox]')
    let t0 = 0
    document.addEventListener('keydown', () => { t0 = performance.now() }, true)
    new MutationObserver(() => { if (t0) { window.__ks.push(performance.now() - t0); t0 = 0 } })
      .observe(document.querySelector('.overlay-root') || document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    return true
  })()`)
  for (const ch of 'react ho') {
    await ev(`w => { const wc = w.overlay.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: ${JSON.stringify(ch === ' ' ? 'Space' : ch)} }); wc.sendInputEvent({ type: 'char', keyCode: ${JSON.stringify(ch)} }); wc.sendInputEvent({ type: 'keyUp', keyCode: ${JSON.stringify(ch === ' ' ? 'Space' : ch)} }) }`)
    await new Promise((r) => setTimeout(r, 40))
  }
  const ks = await overlayJs<number[]>('window.__ks')
  console.log(`[perf] keystroke → DOM ms: ${ks.map((x) => x.toFixed(1)).join(', ')} (max ${Math.max(...ks).toFixed(1)})`)
  expect(ks.length).toBeGreaterThanOrEqual(7)
  expect(Math.max(...ks.slice(1))).toBeLessThan(16) // first keystroke includes one-time JIT warm-up
  await key('Escape')
})

test('sections appear in order (Tabs, History, Archived, Actions, Suggestions) and empty ones are hidden', async () => {
  await openPalette()
  await type('github')
  await expect.poll(sectionTitles).toContain('Tabs')
  const order = ['Tabs', 'History', 'Archived', 'Actions', 'Suggestions']
  const shown = (await sectionTitles()).filter((t) => order.includes(t))
  expect(shown).toEqual(order.filter((t) => shown.includes(t))) // relative order preserved
  expect(shown).not.toContain('Archived') // nothing archived → hidden
  await key('Escape')
})

test('Enter on an open tab switches to it instead of duplicating; Esc returns focus to the page', async () => {
  const before = await ev<number>('(w, core) => core.model.tabs.length')
  await openPalette()
  await type('github')
  // Move to the first Tabs row (after the top "Search" row) and execute.
  await key('Down')
  await key('Return')
  await expect.poll(() => ev<string>('w => w.activeTab()?.url ?? ""')).toContain('github.com')
  expect(await ev<number>('(w, core) => core.model.tabs.length')).toBe(before)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)

  await openPalette()
  await key('Escape')
  await expect.poll(() => ev<boolean>('w => w.activeLive()?.wc.isFocused() ?? false')).toBe(true)
})

test('typed text: the top row searches the web in a new tab; URL-like text shows "Go to"', async () => {
  await openPalette()
  await type('example.org')
  await expect.poll(() => overlayJs<string>('document.querySelector("[role=option]")?.textContent ?? ""')).toContain('Go to')
  await key('Escape')

  const before = await ev<number>('(w, core) => core.model.tabs.length')
  await openPalette()
  await type('kerr newman isco')
  await expect.poll(() => overlayJs<string>('document.querySelector("[role=option]")?.textContent ?? ""')).toContain('Search')
  await key('Return')
  await expect.poll(() => ev<number>('(w, core) => core.model.tabs.length')).toBe(before + 1)
  expect(await ev<string>('w => w.activeTab().url')).toContain('q=kerr%20newman%20isco')
})
