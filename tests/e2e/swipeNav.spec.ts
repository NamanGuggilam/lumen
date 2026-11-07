/**
 * Two-finger swipe back/forward on a page. Wheel sequences go to the PAGE's webContents through
 * `sendInputEvent({ type: 'mouseWheel' })`; the media preload's passive listener runs the gesture model.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication

const A = 'data:text/html,<title>A</title><body style="height:2000px">page A</body>'
const B = 'data:text/html,<title>B</title><body style="height:2000px">page B</body>'
const C =
  'data:text/html,<title>C</title><body style="margin:0"><div id="strip" style="width:100%;height:400px;overflow-x:auto;white-space:nowrap"><div style="display:inline-block;width:4000px;height:380px;background:%23ddd">wide</div></div></body>'

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const title = () => ev<string>('w => w.activeLive().wc.getTitle()')
const shown = () => ev<boolean>('w => !!w.activeLive()')
/** Trackpad-like: fingers moving `dx` per frame (Chromium wheel deltaX sign: positive = toward forward), then momentum. */
const swipe = (dx: number, frames = 18, at = { x: 300, y: 200 }) =>
  ev(`async (w) => {
    const wc = w.activeLive().wc
    const send = (d) => wc.sendInputEvent({ type: 'mouseWheel', x: ${at.x}, y: ${at.y}, deltaX: d, deltaY: 0, hasPreciseScrollingDeltas: true, canScroll: true })
    for (let i = 0; i < ${frames}; i++) { send(${dx}); await new Promise((r) => setTimeout(r, 16)) }
    let m = ${dx}
    for (let i = 0; i < 12; i++) { m *= 0.8; send(m); await new Promise((r) => setTimeout(r, 16)) }
    await new Promise((r) => setTimeout(r, 400))
  }`)
/** Which wheel deltaX sign the page sees as "fingers right" (DOM deltaX < 0). Electron's sendInputEvent may invert it. */
let BACK = -12

test.beforeAll(async () => {
  app = await launchLumen({ userData: freshUserData('lumen-swipenav-'), startUrl: A })
  await expect.poll(title).toBe('A')
  await ev(`w => { w.activeLive().wc.loadURL(${JSON.stringify(B)}); return 1 }`)
  await expect.poll(title).toBe('B')
  expect(await shown()).toBe(true)
  const sign = await ev<number>(`async (w) => {
    const wc = w.activeLive().wc
    const p = wc.executeJavaScript('new Promise((r) => addEventListener("wheel", (e) => r(Math.sign(e.deltaX)), { once: true }))')
    await new Promise((r) => setTimeout(r, 50))
    wc.sendInputEvent({ type: 'mouseWheel', x: 300, y: 200, deltaX: -5, deltaY: 0, hasPreciseScrollingDeltas: true })
    return p
  }`)
  BACK = sign < 0 ? -12 : 12
  await new Promise((r) => setTimeout(r, 400))
})
test.afterAll(async () => {
  await app?.close()
})

test('fingers right goes back; the page slides and the arrow shows meanwhile', async () => {
  await ev(`w => { globalThis.__navArrow = []; const orig = w.send.bind(w); w.send = (t, c, d) => { if (c === 'nav:swipe') globalThis.__navArrow.push(d); return orig(t, c, d) }; return 1 }`)
  await swipe(BACK)
  await expect.poll(title).toBe('A')
  const seen = await app.evaluate(() => (globalThis as any).__navArrow as ({ dir: string; shift: number; armed: boolean } | null)[])
  expect(seen.some((s) => s && s.dir === 'back' && s.shift > 0)).toBe(true)
  expect(seen.some((s) => s?.armed)).toBe(true)
  expect(seen.at(-1)).toBeNull()
  // The page is back in place.
  const r = await ev<{ v: number; c: number }>('w => ({ v: w.activeLive().view.getBounds().x, c: w.contentRect.x })')
  expect(r.v).toBe(r.c)
})

test('fingers left goes forward', async () => {
  await swipe(-BACK)
  await expect.poll(title).toBe('B')
})

test('a short nudge does not navigate', async () => {
  await swipe(BACK, 3)
  await new Promise((r) => setTimeout(r, 300))
  expect(await title()).toBe('B')
})

test('a sideways-scrolling area keeps the gesture (no navigation)', async () => {
  await ev(`w => { w.activeLive().wc.loadURL(${JSON.stringify(C)}); return 1 }`)
  await expect.poll(title).toBe('C')
  await ev(`w => w.activeLive().wc.executeJavaScript('document.getElementById("strip").scrollLeft = 500')`)
  await swipe(BACK, 18, { x: 300, y: 150 })
  await new Promise((r) => setTimeout(r, 300))
  expect(await title()).toBe('C')
})

test('the setting turns it off', async () => {
  await ev(`(w, core) => core.setSettings({ tabs: { swipeNavigation: false } })`)
  await swipe(BACK, 18, { x: 300, y: 600 })
  await new Promise((r) => setTimeout(r, 300))
  expect(await title()).toBe('C')
})
