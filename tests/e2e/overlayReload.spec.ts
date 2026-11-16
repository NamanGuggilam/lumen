/** If the overlay page (re)loads while the floating sidebar is revealed, the sidebar is shown again (never "open" but invisible). */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('floating sidebar survives an overlay reload', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-ovreload-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
  const isOpen = () => ev<boolean>(`async (w) => w.overlayHost.kind === 'sidebar' && (await w.overlay.webContents.executeJavaScript("!!document.querySelector('.sidebar-float.is-open')"))`)
  await new Promise((r) => setTimeout(r, 1500))
  await ev('w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick() }')
  await expect.poll(isOpen, { timeout: 3000 }).toBe(true)
  await ev('w => w.overlay.webContents.reload()')
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 3000 }).toBe(true)
  await expect.poll(isOpen, { timeout: 5000 }).toBe(true)
  await app.close()
})

test('the find bar survives an overlay reload (⌘F just after launch did nothing)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-ovreload-find-'), startUrl: 'data:text/html,<title>P</title>black hole' })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('P')
  await ev(`w => { w.run('find.open'); w.overlay.webContents.reload(); return 1 }`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 5000 }).toBe('find')
  await expect.poll(() => ev<boolean>(`w => w.overlay.webContents.executeJavaScript("document.activeElement?.getAttribute('aria-label') === 'Find in page'")`), { timeout: 5000 }).toBe(true)
  await app.close()
})
