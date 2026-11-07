/** A swipe toward a Space readies its active tab's page (hidden) so it is there on arrival. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('space:prewarm gives the target Space\'s active tab a live view without switching', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-prewarm-') })
  const page = 'data:text/html,' + encodeURIComponent('<title>Other</title>other')
  const ids = await app.evaluate((_e, url) => {
    const m = (globalThis as any).__lumen.core.model
    const home = m.activeSpaceId
    const other = m.spaces.find((s: any) => (!s.kind || s.kind === 'normal') && s.id !== home)
    m.activateSpace(other.id)
    const t = m.createTab({ url, spaceId: other.id, activate: true })
    m.activateSpace(home)
    return { home, other: other.id, tab: t.id }
  }, page)
  const w = (s: string) => app.evaluate((_e, src) => new Function('w', `return (${src})(w)`)((globalThis as any).__lumen.focused()), s)
  // Suspend it like an idle tab would be.
  await w(`w => { w.views.discard?.(${JSON.stringify(ids.tab)}) ?? w.views.destroy?.(${JSON.stringify(ids.tab)}); return 1 }`).catch(() => 0)
  await app.evaluate((_e, id) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(`window.browserAPI.invoke('space:prewarm', { spaceId: ${JSON.stringify(id)} })`), ids.other)
  await expect.poll(() => w(`w => w.views.isLive(${JSON.stringify(ids.tab)})`)).toBe(true)
  expect(await app.evaluate(() => (globalThis as any).__lumen.core.model.activeSpaceId)).toBe(ids.home)
  await app.close()
})
