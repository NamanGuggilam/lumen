/**
 * The right panel slides away over rightPanel.closeMs in plain stepped moves (native animated moves stopped
 * rendering after the first one on macOS), and the panel's left grip resizes it by dragging, at Mini and Wide.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('right panel slide-out is stepped over rightPanel.closeMs', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-panelclose-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  await ev(`(w, core) => { core.setSettings({ edges: { closeMs: 60 }, rightPanel: { closeMs: 300 } }); w.testFocused = true; w.panels.setSize('mini') }`)
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 3000 }).toBe(true)
  await new Promise((r) => setTimeout(r, 500))
  await ev(`w => {
    globalThis.__steps = []
    const o = w.panels.slideTo.bind(w.panels)
    w.panels.slideTo = (f, web) => { globalThis.__steps.push([performance.now(), f.x]); return o(f, web) }
    w.testCursor = { x: 300, y: 300 }; w.edges.tick()
  }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 3000 }).toBe(false)
  await expect.poll(() => ev<boolean>('w => !w.panelHideTimer'), { timeout: 3000 }).toBe(true)
  const steps = await ev<[number, number][]>('() => globalThis.__steps')
  expect(steps.length).toBeGreaterThan(8) // many small moves, not one jump
  const span = steps[steps.length - 1]![0] - steps[0]![0]
  expect(span).toBeGreaterThan(250) // ≈ 300ms
  expect(span).toBeLessThan(700)
  for (let i = 1; i < steps.length; i++) expect(steps[i]![1]).toBeGreaterThanOrEqual(steps[i - 1]![1]) // always moving out
  expect(steps[steps.length - 1]![1]).toBeGreaterThanOrEqual(W) // ends off the window
  await app.close()
})

test('dragging the panel grip resizes it (Mini width, then the Wide share)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-panelgrip-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  await ev(`(w, core) => { core.setSettings({ rightPanel: { mode: 'pinned' } }); w.panels.setSize('mini'); w.panels.select(w.panels.activeId) /* open the site beside the rail */ }`)
  await expect.poll(() => ev<boolean>('w => !!w.panels.frame?.view.getVisible()'), { timeout: 5000 }).toBe(true)
  await new Promise((r) => setTimeout(r, 500))
  const drag = async (dx: number) => {
    await ev(`async (w) => {
      const wc = w.panels.frame.view.webContents
      const y = 400
      // Real mouse events carry screen coordinates (the grip uses them: the panel moves while you drag).
      const b0 = w.panels.frame.view.getBounds(), cb = w.win.getContentBounds()
      const gx0 = cb.x + b0.x + 2, gy = cb.y + b0.y + y
      wc.sendInputEvent({ type: 'mouseDown', x: 2, y, globalX: gx0, globalY: gy, button: 'left', clickCount: 1 })
      for (let i = 1; i <= 10; i++) {
        const gx = gx0 + Math.round(${dx} * i / 10)
        const b = w.panels.frame.view.getBounds()
        wc.sendInputEvent({ type: 'mouseMove', x: gx - cb.x - b.x, y, globalX: gx, globalY: gy, button: 'left', modifiers: ['leftButtonDown'] })
        await new Promise((r) => setTimeout(r, 20))
      }
      const b1 = w.panels.frame.view.getBounds()
      wc.sendInputEvent({ type: 'mouseUp', x: gx0 + ${dx} - cb.x - b1.x, y, globalX: gx0 + ${dx}, globalY: gy, button: 'left', clickCount: 1 })
    }`)
  }
  // The grip is uncovered at any height (y=400 is well below the strip).
  expect(await ev<string>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("document.elementFromPoint(2, 400)?.className ?? ''")`)).toContain('pn-resize')
  const before = await ev<number>('(w, core) => core.settings.rightPanel.width')
  await drag(-80) // drag left: wider
  await expect.poll(() => ev<number>('(w, core) => core.settings.rightPanel.width'), { timeout: 3000 }).toBeGreaterThan(before + 40)
  await ev(`w => w.panels.setSize('wide')`)
  await new Promise((r) => setTimeout(r, 600))
  const frac = await ev<number>('(w, core) => core.settings.rightPanel.wideFraction')
  await drag(120) // drag right: narrower
  await expect.poll(() => ev<number>('(w, core) => core.settings.rightPanel.wideFraction'), { timeout: 3000 }).toBeLessThan(frac - 0.03)
  await app.close()
})
