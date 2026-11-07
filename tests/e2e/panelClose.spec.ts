/** The right panel slides away over rightPanel.closeMs (its own duration), not the left card's quick close. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('right panel slide-out uses rightPanel.closeMs, live', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-panelclose-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  await ev(`(w, core) => {
    core.setSettings({ edges: { closeMs: 60 }, rightPanel: { closeMs: 240 } })
    globalThis.__anims = []
    const o = w.panels.layout.bind(w.panels)
    w.panels.layout = (l) => { if (l.animate) globalThis.__anims.push(l.animate.duration); return o(l) }
    w.testFocused = true
  }`)
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 3000 }).toBe(true)
  await new Promise((r) => setTimeout(r, 400))
  // Wide/Full panels stay until a page click dismisses them (by design); do that, then leave.
  await ev('w => w.onPageMouseDown()')
  await ev(`w => { w.testCursor = { x: 300, y: 300 }; w.edges.tick() }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 3000 }).toBe(false)
  await expect.poll(() => ev<number[]>('() => globalThis.__anims')).toContain(240)
  await app.close()
})
