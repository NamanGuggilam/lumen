import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const page = (title: string, body = '') =>
  `data:text/html,${encodeURIComponent(`<title>${title}</title><body style="margin:0;height:100vh">${body}</body>`)}`

let app: ElectronApplication

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      LUMEN_TEST: '1',
      LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-e2e-')),
      LUMEN_START_URL: page('Fixture'),
    },
  })
  await expect.poll(() => tabTitle(), { timeout: 20_000 }).toBe('Fixture')
  // Pin the edge controller's cursor mid-window: the owner's real mouse near the window edge would
  // otherwise prime (show off-screen) the overlay and make "overlay hidden" assertions flaky.
  await app.evaluate(() => {
    const w = (globalThis as any).__lumen.focused()
    const b = w.win.getContentBounds()
    w.testCursor = { x: Math.round(b.width / 2), y: Math.round(b.height / 2) }
    w.edges.pointer(w.testCursor) // apply now: a prime from real mouse events before the pin must not linger
  })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await app.evaluate(() => (globalThis as any).__lumen.focused().win.focus())
})

// Focus assertions need Lumen frontmost; re-take focus before each test in case another app grabbed it.
test.beforeEach(async () => {
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await app.evaluate(() => (globalThis as any).__lumen?.focused()?.win.focus())
})

test.afterAll(async () => {
  await app?.close()
})

// ── helpers: read main-process state through the LUMEN_TEST hook ────────────
const w = <T>(fn: string) =>
  app.evaluate((_e, src) => {
    const win = (globalThis as any).__lumen?.focused()
    return new Function('w', `return (${src})(w)`)(win)
  }, fn) as Promise<T>

const tabTitle = () => w<string>('w => w?.activeTab()?.title ?? ""')
const overlayVisible = () => w<boolean>('w => w.overlay.getVisible()')
const overlayOnTop = () => w<boolean>('w => w.win.contentView.children.at(-1) === w.overlay')
const pageFocused = () => w<boolean>('w => w.activeLive()?.wc.isFocused() ?? false')
const overlayFocused = () => w<boolean>('w => w.overlay.webContents.isFocused()')
const lastPaint = () => w<number>('w => w.metrics.lastOpenToPaintMs')
const key = (target: 'tab' | 'overlay', keyCode: string, modifiers: string[] = []) =>
  w<void>(`w => {
    const wc = ${target === 'tab' ? 'w.activeLive().wc' : 'w.overlay.webContents'};
    wc.sendInputEvent({ type: 'keyDown', keyCode: ${JSON.stringify(keyCode)}, modifiers: ${JSON.stringify(modifiers)} });
    ${keyCode === 'Return' ? "wc.sendInputEvent({ type: 'char', keyCode: '\\r' });" : ''}
    wc.sendInputEvent({ type: 'keyUp', keyCode: ${JSON.stringify(keyCode)}, modifiers: ${JSON.stringify(modifiers)} });
  }`)
const cmdOrCtrl = process.platform === 'darwin' ? 'meta' : 'control'

test('window launches with one tab and a hidden overlay', async () => {
  expect(await tabTitle()).toBe('Fixture')
  expect(await overlayVisible()).toBe(false)
})

test('overlay is fully hidden when closed and focus returns to the page', async () => {
  await w('w => w.run("urlBar.open")')
  await expect.poll(overlayVisible).toBe(true)
  expect(await overlayOnTop()).toBe(true)
  await expect.poll(overlayFocused).toBe(true)

  await w('w => w.run("urlBar.open")') // ⌘L again toggles it closed
  await expect.poll(overlayVisible).toBe(false)
  await expect.poll(pageFocused).toBe(true)
  expect(await overlayFocused()).toBe(false)
})

test('Esc inside the URL bar dismisses it and refocuses the page', async () => {
  await w('w => w.run("urlBar.open")')
  await expect.poll(overlayFocused).toBe(true)
  await expect.poll(lastPaint).toBeGreaterThan(0)
  await key('overlay', 'Escape')
  await expect.poll(overlayVisible).toBe(false)
  await expect.poll(pageFocused).toBe(true)
})

test('⌘L / Ctrl+L fires while the web page has focus (before-input-event path)', async () => {
  await expect.poll(pageFocused).toBe(true)
  await key('tab', 'L', [cmdOrCtrl])
  await expect.poll(overlayVisible).toBe(true)
  await key('overlay', 'Escape')
  await expect.poll(overlayVisible).toBe(false)
})

test('URL bar navigates on Enter', async () => {
  await w('w => w.run("urlBar.open")')
  await expect.poll(overlayFocused).toBe(true)
  await expect.poll(lastPaint).toBeGreaterThan(0)
  const next = page('Second')
  await w(`w => w.overlay.webContents.insertText(${JSON.stringify(next)})`)
  await key('overlay', 'Return')
  await expect.poll(tabTitle, { timeout: 10_000 }).toBe('Second')
  await expect.poll(overlayVisible).toBe(false)
  await expect.poll(pageFocused).toBe(true)
  await expect.poll(() => w<boolean>('w => w.snapshot().tabs.find(t => t.id === w.snapshot().activeTabId).canGoBack')).toBe(true)
})

test('overlay opens in under 100ms (open → painted, median of 7)', async () => {
  const samples: number[] = []
  for (let i = 0; i < 7; i++) {
    await w('w => { w.metrics.lastOpenToPaintMs = -1; w.run("urlBar.open") }')
    await expect.poll(lastPaint).toBeGreaterThan(0)
    samples.push(await lastPaint())
    const snap = await w<number>('w => w.metrics.lastSnapshotMs')
    if (i === 6) console.log(`snapshot capture+downscale: ${snap.toFixed(1)}ms`)
    await w('w => w.closeOverlay()')
    await expect.poll(overlayVisible).toBe(false)
  }
  samples.sort((a, b) => a - b)
  const median = samples[3]!
  console.log(`overlay open→paint ms: ${samples.map((s) => s.toFixed(1)).join(', ')} (median ${median.toFixed(1)})`)
  expect(median).toBeLessThan(100)
})

test('⌘S cycles the tab sidebar: hidden (full width) → peek (floats, no reflow) → pinned (page shrinks) → hidden', async () => {
  const inset = await w<number>('w => w.core.settings.appearance.pageInset')
  const page = () => w<{ x: number; width: number }>('w => w.activeLive().view.getBounds()')
  const left = () => w<{ mode: string; visible: boolean; floating: boolean }>('w => w.edges.view(w.tabsSide)')

  // Default: auto-hide, page gets the window (only the card inset + hairline).
  expect(await left()).toMatchObject({ mode: 'auto', visible: false })
  const full = await page()
  expect(full.x).toBe(inset + 1)

  await w('w => w.run("sidebar.toggle")') // peek: floats over the page
  expect(await left()).toMatchObject({ mode: 'auto', visible: true, floating: true })
  expect(await page()).toEqual(full) // no reflow
  expect(await w<string | null>('w => w.overlayHost.kind')).toBe('sidebar')

  await w('w => w.run("sidebar.toggle")') // pin: docked, page card shrinks
  expect(await left()).toMatchObject({ mode: 'pinned', visible: true, floating: false })
  // The page card glides to its docked bounds (native 240ms animation), so wait for it to settle.
  await expect.poll(async () => (await page()).x, { timeout: 3000 }).toBeGreaterThan(full.x)
  await expect.poll(async () => (await page()).width < full.width, { timeout: 3000 }).toBe(true)
  expect(await w<boolean>('w => w.overlay.getVisible()')).toBe(false)

  await w('w => w.run("sidebar.toggle")') // back to auto-hide
  expect(await left()).toMatchObject({ mode: 'auto', visible: false })
  await expect.poll(page, { timeout: 3000 }).toEqual(full)
})
