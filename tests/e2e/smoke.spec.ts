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

test('sidebar toggle gives the page the full width', async () => {
  const before = await w<{ x: number; width: number }>('w => w.activeLive().view.getBounds()')
  await w('w => w.run("sidebar.toggle")')
  const after = await w<{ x: number; width: number }>('w => w.activeLive().view.getBounds()')
  // Page card: collapsed → only the outer inset (+1px hairline) remains on the left.
  expect(after).toEqual(await w('w => w.contentRect'))
  expect(after.x).toBe(await w<number>('w => w.core.settings.appearance.pageInset + 1'))
  expect(after.width).toBeGreaterThan(before.width)
  await w('w => w.run("sidebar.toggle")')
  expect((await w<{ x: number }>('w => w.activeLive().view.getBounds()')).x).toBe(before.x)
})
