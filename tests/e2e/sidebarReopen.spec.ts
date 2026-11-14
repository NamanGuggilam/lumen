/**
 * Coming back to the edge while the floating sidebar is still sliding shut must reopen it and keep it open. The
 * owner's edge trace showed the old close finishing ~60ms after the re-reveal and shutting it again ("glitchy").
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('returning to the edge during the close slide keeps the sidebar open', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-sbreopen-'), startUrl: 'data:text/html,<title>P</title>p', env: { LUMEN_EDGE_TRACE: '1' } })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const isOpen = () => ev<boolean>(`w => w.overlay.webContents.executeJavaScript("!!document.querySelector('.sidebar-float.is-open')")`)
    const state = () => ev<{ visible: boolean; kind: string | null }>('w => ({ visible: w.edges.view(w.tabsSide).visible, kind: w.overlayHost.kind })')
    await new Promise((r) => setTimeout(r, 1200))
    await ev(`w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick(); return 1 }`)
    await expect.poll(isOpen, { timeout: 2000 }).toBe(true)

    for (const backAfter of [0, 30, 80]) {
      // Leave: after the hide delay the close slide starts.
      await ev(`w => { w.testCursor = { x: 700, y: 300 }; w.edges.tick(); return 1 }`)
      await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 2000, intervals: [5] }).toBe(false)
      await new Promise((r) => setTimeout(r, backAfter))
      // Back at the edge mid-slide.
      await ev(`w => { w.testCursor = { x: 2, y: 300 }; w.edges.tick(); return 1 }`)
      // ...and straight on into the sidebar, as a person does (the trace's failure: it shut under the cursor).
      await new Promise((r) => setTimeout(r, 60))
      await ev(`w => { w.testCursor = { x: 120, y: 300 }; w.edges.tick(); return 1 }`)
      await new Promise((r) => setTimeout(r, 700))
      expect(await state(), `back after ${backAfter}ms`).toEqual({ visible: true, kind: 'sidebar' })
      expect(await isOpen(), `back after ${backAfter}ms`).toBe(true)
    }
  } finally {
    await app.close()
  }
})
