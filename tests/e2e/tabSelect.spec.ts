/** ⌘-click in the tab bar selects every tab from the last selected one; right-click groups the selection. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('⌘-click selects a run of tabs; right-click makes a tab group (or a folder) out of them', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabselect-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    const mk = (t: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page(t))
    const [a, b, c, d] = [await mk('A'), await mk('B'), await mk('C'), await mk('D')]
    const tab = (id: string) => `[data-testid="strip-tab"][data-tab-id="${id}"]`
    await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="strip-tab"]').length`)).toBe(5)
    const click = (id: string, meta: boolean) => chrome(`document.querySelector('${tab(id)}').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: ${meta} })); 1`)
    const selected = () => chrome<string[]>(`[...document.querySelectorAll('[data-testid="strip-tab"][data-selected="true"]')].map((e) => e.dataset.tabId)`)

    // Go to A, then ⌘-click C: A, B and C are selected (from the tab you are on to the clicked one). Nothing navigates.
    await click(a, false)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(a)
    await click(c, true)
    await expect.poll(selected).toEqual([a, b, c])
    expect(await ev<string>('(w, core) => core.model.activeTabId')).toBe(a)
    // ⌘-click D extends from the last selected tab (C).
    await click(d, true)
    await expect.poll(selected).toEqual([a, b, c, d])
    // Esc clears; a plain click clears too.
    await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`)
    await expect.poll(selected).toEqual([])

    // Select B..D and right-click one of them: the menu is about the three tabs. Pick "New tab group".
    await click(b, false)
    await click(d, true)
    await expect.poll(selected).toEqual([b, c, d])
    await chrome(`document.querySelector('${tab(c)}').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); 1`)
    await expect.poll(() => ev<string[] | null>('w => w.testMenu ? w.testMenu.items.map((i) => i.label) : null')).toEqual([
      'New tab group with these 3 tabs',
      'New folder with these 3 tabs',
      'Move to group or folder',
      'Close these 3 tabs',
      'Clear selection',
    ])
    await ev('w => { w.testMenu.pick([0]); return 1 }')
    await expect.poll(() => ev<{ group: boolean; tabs: string[] }[]>(`(w, core) => core.model.folders.map((f) => ({ group: !!f.group, tabs: core.model.openTabs.filter((t) => t.folderId === f.id).sort((x, y) => x.order - y.order).map((t) => t.id) }))`)).toEqual([{ group: true, tabs: [b, c, d] }])
    await expect.poll(selected).toEqual([])
    // The chip is in the bar, followed by its three tabs; the others are untouched.
    expect(await chrome<string[]>(`[...document.querySelectorAll('[data-testid="strip-tab"], [data-testid="strip-chip"]')].map((e) => e.dataset.testid === 'strip-chip' ? 'chip' : e.dataset.tabId)`)).toEqual([home, a, 'chip', b, c, d])
    // A right-click on a tab that is not part of a selection still gives the single-tab menu.
    await chrome(`document.querySelector('${tab(a)}').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); 1`)
    await expect.poll(() => ev<string | null>('w => w.testMenu ? w.testMenu.items[0].label : null')).toBe('New tab group with this tab')
    await ev('w => { w.testMenu.pick(null); return 1 }')
  } finally {
    await app.close()
  }
})
