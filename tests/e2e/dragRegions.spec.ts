/**
 * Window-drag regions must be empty leaves. A `-webkit-app-region: drag` container swallows REAL clicks and
 * scrolls on everything inside it (even children marked no-drag): the pinned sidebar went dead that way.
 * Synthetic input bypasses macOS's hit test, so this checks the regions themselves.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('no interactive element sits inside a drag region (pinned sidebar)', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-dragreg-'), startUrl: 'data:text/html,<title>A</title>a' })
  try {
    const ev = <T>(src: string) =>
      app.evaluate((_e, s) => {
        const L = (globalThis as any).__lumen
        return new Function('w', `return (${s})(w)`)(L.focused())
      }, src) as Promise<T>
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) {
      await ev(`w => w.run('sidebar.toggle')`)
      await new Promise((r) => setTimeout(r, 300))
    }
    await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
    await expect.poll(() => ev<number>(`w => w.chrome.webContents.executeJavaScript('document.querySelectorAll("[data-testid=rail-space]").length')`)).toBeGreaterThan(0)
    const res = await ev<{ bad: string[]; drags: number }>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(`(() => {
      const region = (el) => getComputedStyle(el).getPropertyValue('-webkit-app-region')
      const all = [...document.querySelectorAll('*')]
      const drags = all.filter((el) => region(el) === 'drag')
      const bad = drags.filter((el) => el.querySelector('button, input, a, [role], [data-dnd-row], [tabindex]')).map((el) => el.className)
      return { bad, drags: drags.length }
    })()`)})`)
    expect(res.bad).toEqual([])
    expect(res.drags).toBeGreaterThan(3)
  } finally {
    await app.close()
  }
})
