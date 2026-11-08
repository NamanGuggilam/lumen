/**
 * Another overlay replacing the floating sidebar (here the ⌘T palette) releases its reveal: the window buttons
 * hide with it, and the next trip to the edge opens the sidebar again instead of finding it "already open".
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('a replaced floating sidebar is released and reopens from the edge', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-sbrel-'), startUrl: 'data:text/html,<title>P</title>p' })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const tabs = () => ev<{ visible: boolean; floating: boolean }>('w => w.edges.view(w.tabsSide)')
    const buttons = () => ev<boolean>('w => w.windowButtonsShown')
    await new Promise((r) => setTimeout(r, 1200))
    await ev(`w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick(); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 2000 }).toBe('sidebar')
    expect(await buttons()).toBe(true)

    // The cursor stays over where the sidebar was (it would keep a stale reveal alive), and ⌘T takes the overlay.
    await ev(`w => { w.testCursor = { x: 120, y: 300 }; w.edges.tick(); w.run('tab.new'); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('palette')
    expect((await tabs()).visible).toBe(false)
    expect(await buttons()).toBe(false)

    await ev(`w => { w.closeOverlay({ animate: false }); w.edges.tick(); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)
    expect((await tabs()).visible).toBe(false)
    expect(await buttons()).toBe(false)

    // Back to the edge: it opens again.
    await ev(`w => { w.testCursor = { x: 2, y: 300 }; w.edges.tick(); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 2000 }).toBe('sidebar')
    await expect.poll(() => ev<boolean>(`w => w.overlay.webContents.executeJavaScript("!!document.querySelector('.sidebar-float.is-open')")`)).toBe(true)
    expect(await buttons()).toBe(true)
  } finally {
    await app.close()
  }
})
