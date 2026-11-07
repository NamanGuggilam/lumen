/** The new-Space dialog fits the window and its Create Space button is visible and works. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('new Space: Create Space button is on screen (even in a short window) and creates the Space', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-spacedlg-') })
  await app.evaluate(() => {
    const L = (globalThis as any).__lumen
    L.core.setSettings({ sidebar: { mode: 'pinned' } })
    const w = L.focused().win
    w.setBounds({ ...w.getBounds(), height: 640 })
  })
  const inChrome = <T>(c: string) => app.evaluate((_e, c) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(c), c) as Promise<T>
  await expect.poll(() => inChrome<boolean>(`!!document.querySelector('.dock.is-open .sb-rail-add')`)).toBe(true)
  const before = await app.evaluate(() => (globalThis as any).__lumen.core.model.spaces.length)
  await inChrome(`document.querySelector('.dock .sb-rail-add').click(); 1`)
  await expect.poll(() => inChrome<boolean>(`!!document.querySelector('[data-testid=space-editor-submit]')`)).toBe(true)
  const r = await inChrome<{ top: number; bottom: number; h: number }>(`(() => { const b = document.querySelector('[data-testid=space-editor-submit]').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: innerHeight } })()`)
  expect(r.top).toBeGreaterThanOrEqual(0)
  expect(r.bottom).toBeLessThanOrEqual(r.h)
  await inChrome(`(() => { const i = document.querySelector('.sb-pop-name'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Lab'); i.dispatchEvent(new Event('input', { bubbles: true })); return 1 })()`)
  await inChrome(`document.querySelector('[data-testid=space-editor-submit]').click(); 1`)
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.core.model.spaces.length)).toBe(before + 1)
  expect(await app.evaluate(() => (globalThis as any).__lumen.core.model.spaces.some((s: any) => s.name === 'Lab'))).toBe(true)
  await app.close()
})
