/**
 * Owner: in "Move to Space" the Space names opened to the LEFT (off the window) from the floating sidebar, whose
 * overlay view is only as wide as the sidebar. While a menu is open the view widens toward the page (the card keeps
 * its width), and submenus open to the right.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('floating sidebar: "Move to Space" opens to the right, inside the window', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-floatsub-'), startUrl: 'data:text/html,<title>A</title>a' })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const ov = <T>(js: string) => ev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
    await ev(`w => w.chrome.webContents.executeJavaScript("window.browserAPI.invoke('space:create', { name: 'Other', color: '#8a9a7b' }).then(() => 1)")`)
    await new Promise((r) => setTimeout(r, 800))
    // Creating a Space switches to it: go back to the one holding the start tab.
    await ev(`(w) => { const L = globalThis.__lumen; const t = L.core.model.openTabs[0]; L.core.model.activateSpace(t.spaceId); return 1 }`)
    await new Promise((r) => setTimeout(r, 600))
    await ev('w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick() }')
    await expect.poll(() => ev<boolean>(`async (w) => w.overlayHost.kind === 'sidebar' && (await w.overlay.webContents.executeJavaScript("!!document.querySelector('.sidebar-float.is-open')"))`), { timeout: 4000 }).toBe(true)
    await ev('w => { w.testCursor = { x: 120, y: 300 }; w.edges.tick() }')
    const narrow = await ev<number>('w => w.overlay.getBounds().width')
    const card0 = await ov<number>(`document.querySelector('.sidebar-float').getBoundingClientRect().width`)
    await ov(`(() => { const r = document.querySelector('.sb-cur [data-testid="tab-row"]').getBoundingClientRect(); document.querySelector('.sb-cur [data-testid="tab-row"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + 40, clientY: r.y + 8 })); return 1 })()`)
    await expect.poll(() => ov<boolean>(`!!document.querySelector('.sb-menu')`)).toBe(true)
    await expect.poll(() => ev<number>('w => w.overlay.getBounds().width')).toBeGreaterThan(narrow)
    // The card did not stretch with the view.
    expect(Math.abs((await ov<number>(`document.querySelector('.sidebar-float').getBoundingClientRect().width`)) - card0)).toBeLessThan(2)
    await ov(`[...document.querySelectorAll('.sb-menu-parent')].find((b) => b.textContent.includes('Move to Space')).click(); 1`)
    await expect.poll(() => ov<boolean>(`!!document.querySelector('.sb-submenu')`)).toBe(true)
    await new Promise((r) => setTimeout(r, 200))
    const geo = await ov<{ menuRight: number; subLeft: number; subRight: number; vw: number; names: string[] }>(`(() => {
      const m = document.querySelector('.sb-menu:not(.sb-submenu)').getBoundingClientRect()
      const s = document.querySelector('.sb-submenu').getBoundingClientRect()
      return { menuRight: m.right, subLeft: s.left, subRight: s.right, vw: innerWidth, names: [...document.querySelectorAll('.sb-submenu button')].map((b) => b.textContent) }
    })()`)
    expect(geo.names.some((n) => n.includes('Other'))).toBe(true)
    expect(geo.subLeft).toBeGreaterThanOrEqual(geo.menuRight - 8) // to the right of the menu
    expect(geo.subRight).toBeLessThanOrEqual(geo.vw) // fully inside the (widened) view
    // Closing the menu narrows the view again.
    // Escape closes the submenu, a second Escape the menu.
    await ov(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`)
    await new Promise((r) => setTimeout(r, 100))
    await ov(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`)
    await expect.poll(() => ov<boolean>(`!!document.querySelector('.sb-menu')`)).toBe(false)
    await expect.poll(() => ev<number>('w => w.overlay.getBounds().width')).toBe(narrow)
  } finally {
    await app.close()
  }
})
