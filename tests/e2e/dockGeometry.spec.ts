/** The chrome renderer's page-card frame lines up with main's contentRect (rail included), docked and with a kept rail. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('page card frame matches the native page view: docked sidebar and kept rail', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-dock-') })
  const geo = () =>
    app.evaluate(async () => {
      const w = (globalThis as any).__lumen.focused()
      const card = await w.chrome.webContents.executeJavaScript(`(() => { const r = document.querySelector('.page-card').getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width) } })()`)
      return { card, view: w.activeLive().view.getBounds(), cr: w.contentRect }
    })
  const set = (patch: object) => app.evaluate((_e, p) => (globalThis as any).__lumen.core.setSettings(p), patch)
  // The web view sits 1px inside the card frame (its border).
  const aligned = async () => {
    const g = await geo()
    return g.view.x === g.cr.x && g.card.x + 1 === g.view.x
  }
  await set({ sidebar: { mode: 'pinned' } })
  await expect.poll(aligned, { timeout: 5000 }).toBe(true)
  expect((await geo()).view.x).toBe(248 + 48 + 1) // column + rail + border
  await set({ sidebar: { mode: 'auto', keepRailVisible: true } })
  await expect.poll(aligned, { timeout: 5000 }).toBe(true)
  expect((await geo()).view.x).toBe(48 + 1)
  await app.close()
})
