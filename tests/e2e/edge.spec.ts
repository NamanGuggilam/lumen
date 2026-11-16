import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Edge reveal through REAL input events (before-mouse-event), not the test cursor seam.
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const page = `data:text/html,${encodeURIComponent('<title>Page</title><body>page</body>')}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_TEST_REAL_CURSOR: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-edge-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Page')
  // Chromium synthesizes mouse events at the physical cursor when views change under it: park the
  // window beside the real cursor so only this test's events reach it.
  await app.evaluate(({ screen, BaseWindow }) => {
    const c = screen.getCursorScreenPoint()
    for (const w of BaseWindow.getAllWindows()) w.setBounds({ ...w.getBounds(), x: c.x + 200, y: Math.max(0, c.y - 200) })
  })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => { w.win.focus(); w.testCursor = undefined; w.testFocused = true }')
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const y = 300
const chromeMove = (x: number) => ev(`w => w.chrome.webContents.sendInputEvent({ type: 'mouseMove', x: ${x}, y: ${y} })`)
const pageMove = (x: number) =>
  ev(`w => { const b = w.activeLive().view.getBounds(); w.activeLive().wc.sendInputEvent({ type: 'mouseMove', x: ${x} - b.x, y: ${y} - b.y }) }`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('resting at the left edge (no approach) reveals the floating sidebar after the resting delay', async () => {
  await pageMove(600)
  await sleep(100) // velocity window expires: the next event is a rest, not an approach
  await chromeMove(1)
  await sleep(10)
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(false) // still resting
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 600, intervals: [10] }).toBe('sidebar')
  // The card is already mounted: open is a class flip, not a mount.
  await expect.poll(() => ev<boolean>('w => w.overlay.webContents.executeJavaScript("document.querySelector(\\".sidebar-float\\").classList.contains(\\"is-open\\")")')).toBe(true)
})

test('moving toward the edge into the gutter reveals at once (0 ms), anywhere in the gutter', async () => {
  await ev(`w => w.overlay.webContents.sendInputEvent({ type: 'mouseLeave', x: 400, y: ${y} })`)
  await pageMove(600)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible() && w.overlayHost.kind === "sidebar"'), { timeout: 1500 }).toBe(false)
  await sleep(100)
  await pageMove(60)
  await sleep(16)
  const gutter = await ev<number>('w => w.contentRect.x')
  await chromeMove(gutter - 1) // innermost pixel of the gutter, slow approach (~3 px/ms)
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
})

test('leaving hides it after the 150ms hide delay', async () => {
  await ev(`w => w.overlay.webContents.sendInputEvent({ type: 'mouseLeave', x: 400, y: ${y} })`)
  await pageMove(600)
  await sleep(60)
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 600 }).toBe(false)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
})

test('a fast flick reveals on the event itself (no delay)', async () => {
  await pageMove(600)
  await sleep(100)
  for (const x of [200, 120, 40]) {
    await pageMove(x)
    await sleep(8)
  }
  await chromeMove(1)
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
  await ev(`w => w.overlay.webContents.sendInputEvent({ type: 'mouseLeave', x: 400, y: ${y} })`)
  await pageMove(600)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()'), { timeout: 1000 }).toBe(false)
})

test('near the edge the overlay is primed off-screen: visible, but covering none of the page', async () => {
  await pageMove(600)
  await sleep(50)
  await pageMove(100) // within the prime distance, not in the hot zone
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(true)
  const b = await ev<{ x: number; width: number }>('w => w.overlay.getBounds()')
  expect(b.x + b.width).toBeLessThanOrEqual(0) // entirely left of the window
  expect(await ev<string | null>('w => w.overlayHost.kind')).toBeNull()
  // Moving away releases it.
  await pageMove(700)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
})

test('right edge: the panel slides in from a single resting event after the resting delay', async () => {
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await pageMove(600)
  await sleep(100)
  await chromeMove(W - 1)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 600, intervals: [10] }).toBe(true)
})

test('a quick move left that skips the strip and leaves the window still opens the sidebar (approach zone)', async () => {
  await ev(`w => w.overlay.webContents.sendInputEvent({ type: 'mouseLeave', x: 400, y: ${y} })`)
  await pageMove(700)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 3000 }).toBe(false)
  await sleep(120)
  await pageMove(160)
  await sleep(8)
  await pageMove(60) // still outside the approach zone (32px)
  await sleep(8)
  // The next thing the OS reports is the pointer leaving the window through the left edge.
  await ev(`w => { const b = w.activeLive().view.getBounds(); w.activeLive().wc.sendInputEvent({ type: 'mouseLeave', x: -2 - b.x, y: ${y} - b.y }) }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 500, intervals: [10] }).toBe(true)
})
