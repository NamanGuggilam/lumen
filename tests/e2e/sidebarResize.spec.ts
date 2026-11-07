/** Dragging the tab column's edge resizes it, and the width sticks in Settings. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('drag the sidebar edge to resize it (docked)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-resize-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  const inChrome = <T>(code: string) => app.evaluate((_e, c) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(c), code) as Promise<T>
  await ev('(w, core) => { w.testFocused = true; core.setSettings({ sidebar: { mode: "pinned" } }) }')
  await expect.poll(() => ev<number>('w => w.contentRect.x')).toBe(248 + 48 + 1)
  // Wait for the dock's slide-in to finish (the handle moves with it).
  // …and for the handle to sit at its final spot: rail 48 + column 248 − handle 8.
  await expect.poll(() => inChrome<number>(`(() => { const e = document.querySelector('.dock.is-open:not(.is-moving) .sb-resize'); return e ? Math.round(e.getBoundingClientRect().x) : -1 })()`), { timeout: 5000 }).toBe(288)
  await new Promise((r) => setTimeout(r, 300))
  const h = await inChrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('.sb-resize').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
  expect(h.x).toBeLessThan(296) // inside the chrome view, not under the page view
  const hit = await inChrome<string>(`(() => { window.__pe = []; for (const t of ['pointerdown', 'pointermove', 'pointerup']) document.addEventListener(t, (e) => window.__pe.push(t + ':' + e.target.className), true); const el = document.elementFromPoint(${h.x}, ${h.y}); return el ? el.className : 'null @' + innerWidth + 'x' + innerHeight })()`)
  console.log('HIT', hit)
  await ev('w => { globalThis.__sw = []; const o = w.setSidebar.bind(w); w.setSidebar = (p) => { globalThis.__sw.push(p.width); return o(p) } }')
  await ev(`async (w) => {
    const wc = w.chrome.webContents
    wc.sendInputEvent({ type: 'mouseDown', x: ${h.x}, y: ${h.y}, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 10; i++) { wc.sendInputEvent({ type: 'mouseMove', x: ${h.x} + 8 * i, y: ${h.y}, button: 'left', modifiers: ['leftButtonDown'] }); await new Promise((r) => setTimeout(r, 16)) }
    wc.sendInputEvent({ type: 'mouseUp', x: ${h.x + 80}, y: ${h.y}, button: 'left', clickCount: 1 })
  }`)
  console.log('SW', await ev<string>('w => JSON.stringify(globalThis.__sw)'))
  console.log('PE', await inChrome<string>('JSON.stringify([...new Set(window.__pe)])'))
  await expect.poll(() => ev<number>('w => w.edges.view(w.tabsSide).width')).toBeGreaterThan(300)
  await expect.poll(() => ev<number>('(w, core) => core.settings.sidebar.width')).toBeGreaterThan(300)
  const docked = await ev<number>('w => w.edges.view(w.tabsSide).width')
  expect(await ev<number>('w => w.contentRect.x')).toBe(docked + 48 + 1)
  await app.close()
})

test('the floating sidebar stays open while the pointer is anywhere over its card (incl. the outer edge with the row actions)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-float-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
  await ev('w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick() }')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 2000 }).toBe('sidebar')
  // Settled card edge: inset 8 + rail 48 + column 248 + inset 8.
  const cardRight = () => ev<number>(`async (w) => w.overlay.webContents.executeJavaScript("(document.querySelector('.sidebar-float.is-open') ? Math.round(document.querySelector('.sidebar-float.is-open').getBoundingClientRect().right) : -1)")`)
  await expect.poll(cardRight, { timeout: 3000 }).toBe(312)
  const right = 312
  // Rest just inside the card's right edge for well past the hide delay.
  await ev(`w => { w.testCursor = { x: ${right - 3}, y: 300 }; w.edges.tick() }`)
  await new Promise((r) => setTimeout(r, 600))
  await ev('w => w.edges.tick()')
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
  // Just outside the card it hides.
  await ev(`w => { w.testCursor = { x: ${right + 40}, y: 300 }; w.edges.tick() }`)
  await expect.poll(async () => { await ev('w => w.edges.tick()'); return ev<boolean>('w => w.edges.view(w.tabsSide).visible') }, { timeout: 2000 }).toBe(false)
  await app.close()
})
