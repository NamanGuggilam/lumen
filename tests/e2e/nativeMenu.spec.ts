/**
 * Sidebar context menus are native macOS menus (they draw above the page views; an HTML submenu past the sidebar's
 * edge was hidden under the page). Under LUMEN_TEST main keeps the open menu in `w.testMenu` instead of popping it up.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('"Move to Space" lists the other Spaces and moves the tab', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-nativemenu-'), startUrl: 'data:text/html,<title>A</title>a' })
  try {
    const ev = <T>(src: string) =>
      app.evaluate((_e, s) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
      }, src) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
    const other = await ev<string>(`(w, core) => { const home = core.model.openTabs[0].spaceId; const s = core.model.createSpace({ name: 'Other Space', color: '#8a9a7b' }); core.model.activateSpace(home); return s.id }`)
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) await ev(`w => w.run('sidebar.toggle')`)
    await expect.poll(() => chrome<number>(`document.querySelectorAll('.sb-cur [data-testid="tab-row"]').length`)).toBeGreaterThan(0)
    const tabId = await ev<string>('(w, core) => core.model.openTabs[0].id')
    await chrome(`(() => { const row = document.querySelector('.sb-cur [data-testid="tab-row"]'); const r = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + 40, clientY: r.y + 8 })); return 1 })()`)
    await expect.poll(() => ev<boolean>('w => !!w.testMenu')).toBe(true)
    const menu = await ev<{ label: string; submenu?: { label: string }[] }[]>('w => w.testMenu.items')
    const i = menu.findIndex((m) => m.label === 'Move to Space')
    expect(i).toBeGreaterThanOrEqual(0)
    const j = menu[i]!.submenu!.findIndex((m) => m.label.includes('Other Space'))
    expect(j).toBeGreaterThanOrEqual(0)
    // While the menu is open the floating sidebar is held open; picking runs the item.
    await ev(`w => { w.testMenu.pick([${i}, ${j}]); return 1 }`)
    await expect.poll(() => ev<string>(`(w, core) => core.model.getTab(${JSON.stringify(tabId)})?.spaceId`)).toBe(other)
    await expect.poll(() => ev<boolean>('w => w.testMenu === null')).toBe(true)
  } finally {
    await app.close()
  }
})
