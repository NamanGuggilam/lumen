/** Dragging the tab column's edge resizes it, and the width sticks in Settings. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('drag the sidebar edge to resize it (docked)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-resize-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  const inChrome = <T>(code: string) => app.evaluate((_e, c) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(c), code) as Promise<T>
  await ev('(w, core) => { w.testFocused = true; core.setSettings({ sidebar: { mode: "pinned" } }) }')
  await expect.poll(() => ev<number>('w => w.contentRect.x')).toBe(248 + 48 + 1)
  const h = await inChrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('.sb-resize').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
  expect(h.x).toBeLessThan(296) // inside the chrome view, not under the page view
  const hit = await inChrome<string>(`(() => { window.__pe = []; for (const t of ['pointerdown', 'pointermove', 'pointerup']) document.addEventListener(t, (e) => window.__pe.push(t + ':' + e.target.className), true); const el = document.elementFromPoint(${h.x}, ${h.y}); return el ? el.className : 'null @' + innerWidth + 'x' + innerHeight })()`)
  console.log('HIT', hit)
  await ev(`async (w) => {
    const wc = w.chrome.webContents
    wc.sendInputEvent({ type: 'mouseDown', x: ${h.x}, y: ${h.y}, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 10; i++) { wc.sendInputEvent({ type: 'mouseMove', x: ${h.x} + 8 * i, y: ${h.y}, button: 'left', modifiers: ['leftButtonDown'] }); await new Promise((r) => setTimeout(r, 16)) }
    wc.sendInputEvent({ type: 'mouseUp', x: ${h.x + 80}, y: ${h.y}, button: 'left', clickCount: 1 })
  }`)
  console.log('PE', await inChrome<string>('JSON.stringify([...new Set(window.__pe)])'))
  await expect.poll(() => ev<number>('w => w.edges.view(w.tabsSide).width')).toBeGreaterThan(300)
  await expect.poll(() => ev<number>('(w, core) => core.settings.sidebar.width')).toBeGreaterThan(300)
  const docked = await ev<number>('w => w.edges.view(w.tabsSide).width')
  expect(await ev<number>('w => w.contentRect.x')).toBe(docked + 48 + 1)
  await app.close()
})
