/** Revealing the floating sidebar while a passing popover (site info) is open: the popover gives way. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('the floating sidebar opens over the site-info popover', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-sbpop-'), startUrl: 'data:text/html,<title>P</title>p' })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    await new Promise((r) => setTimeout(r, 1200))
    await ev(`w => { w.testFocused = true; w.testCursor = { x: 700, y: 300 }; w.edges.tick(); w.openOverlay('siteinfo'); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('siteinfo')
    await ev('w => { w.testCursor = { x: 2, y: 300 }; w.edges.tick(); return 1 }')
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 2000 }).toBe('sidebar')
    await expect.poll(() => ev<boolean>(`w => w.overlay.webContents.executeJavaScript("!!document.querySelector('.sidebar-float.is-open')")`)).toBe(true)
  } finally {
    await app.close()
  }
})
