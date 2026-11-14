/**
 * Real ⌘F through macOS (System Events keystrokes; needs Accessibility for the terminal, so opt-in with
 * LUMEN_E2E_REAL_KEYS=1): the page sees ⌘F first. A page that takes it (Google Docs opens its own find on its canvas
 * text) keeps it; otherwise the application Menu opens Lumen's find bar.
 */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { freshUserData, launchLumen } from './helpers/launch'
const html = `<title>K</title><body><p>hello findable words</p><script>
window.got = 0; window.take = false;
addEventListener('keydown', (e) => { if (e.metaKey && e.key === 'f') { window.got++; if (window.take) e.preventDefault() } })
</script></body>`
test.skip(!process.env.LUMEN_E2E_REAL_KEYS || process.platform !== 'darwin', 'opt-in: real macOS keystrokes')
test('real ⌘F: the page gets it first; Lumen finds when the page does not take it', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-keys-'), startUrl: 'data:text/html,' + encodeURIComponent(html) })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20000 }).toBe('K')
  const pid = app.process().pid!
  const front = () => execFileSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`])
  const key = () => { front(); execFileSync('osascript', ['-e', `tell application "System Events" to keystroke "f" using command down`]) }
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => { w.win.focus(); w.activeLive().wc.focus(); return 1 }')
  await new Promise((r) => setTimeout(r, 500))
  key()
  await new Promise((r) => setTimeout(r, 800))
  expect(await ev('w => w.activeLive().wc.executeJavaScript("window.got")')).toBe(1)
  expect(await ev('w => w.overlayHost.kind')).toBe('find')
  await ev('w => { w.closeOverlay({ animate: false }); w.activeLive().wc.executeJavaScript("window.take = true"); w.activeLive().wc.focus(); return 1 }')
  await new Promise((r) => setTimeout(r, 500))
  key()
  await new Promise((r) => setTimeout(r, 800))
  expect(await ev('w => w.activeLive().wc.executeJavaScript("window.got")')).toBe(2)
  expect(await ev('w => w.overlayHost.kind')).toBe(null)
  await app.close()
})
