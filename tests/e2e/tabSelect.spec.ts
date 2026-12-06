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
    // Real input (not a synthetic DOM event): the mouse goes through Chromium's input pipeline, as a hand does.
    const click = async (id: string, meta: boolean, key: 'meta' | 'shift' = 'meta') => {
      // The bar moves (tabs grow in and shrink away): click once it is still.
      await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
      const at = await chrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('${tab(id)}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
      await ev(`(w, core, a) => { const wc = w.chrome.webContents; const m = a.mods; wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y, modifiers: m }); wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1, modifiers: m }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'left', clickCount: 1, modifiers: m }); return 1 }`, { ...at, mods: meta ? [key] : [] })
    }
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
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(b)
    await click(d, true, 'shift')
    await expect.poll(selected).toEqual([b, c, d])
    const mid = await chrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('${tab(c)}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
    await ev(`(w, core, a) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'right', clickCount: 1 }); return 1 }`, mid)
    await expect.poll(() => ev<string[] | null>('w => w.testMenu ? w.testMenu.items.map((i) => i.label) : null')).toEqual([
      'New tab group with these 3 tabs',
      'New folder with these 3 tabs',
      'Move to group or folder',
      'Copy links of these 3 tabs',
      'Close these 3 tabs',
      'Clear selection',
    ])
    // Copy links: the three addresses, one per line, in bar order. The selection stays. (The clipboard is put back.)
    const before = await app.evaluate(({ clipboard }) => clipboard.readText())
    try {
      await ev('w => { w.testMenu.pick([3]); return 1 }')
      await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe([page('B'), page('C'), page('D')].join('\n'))
    } finally {
      await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), before)
    }
    expect(await selected()).toEqual([b, c, d])
    await ev(`(w, core, a) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'right', clickCount: 1 }); return 1 }`, mid)
    await expect.poll(() => ev<number>('w => w.testMenu ? w.testMenu.items.length : 0')).toBe(6)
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

test('Shift-click in the sidebar list selects a run of tabs too, shared with the bar; right-click groups them', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabselect-sb-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    // The sidebar lists the tabs (tabs.layout vertical).
    await ev(`(w, core) => { core.setSettings({ tabs: { layout: 'vertical' } }); return 1 }`)
    const mk = (t: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page(t))
    const [a, b, c, d] = [await mk('A'), await mk('B'), await mk('C'), await mk('D')]
    await ev(`(w, core) => { if (w.edgeView('left').mode !== 'pinned') { w.run('sidebar.toggle'); w.run('sidebar.toggle') } return 1 }`)
    await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
    const row = (id: string) => `.dock [data-testid="tab-row"][data-dnd-row="${id}"]`
    // Wait for the sidebar to be on screen (it slides in; a neighbouring Space's copy of the list sits off screen).
    await expect.poll(() => chrome<boolean>(`[...document.querySelectorAll('${row(d)}')].some((e) => { const q = e.getBoundingClientRect(); return q.left >= 0 && q.width > 0 })`)).toBe(true)
    const centre = (sel: string) => chrome<{ x: number; y: number }>(`(() => { const r = [...document.querySelectorAll('${sel}')].map((e) => e.getBoundingClientRect()).find((q) => q.left >= 0 && q.width > 0); return { x: Math.round(r.left + r.width / 3), y: Math.round(r.top + r.height / 2) } })()`)
    const click = async (id: string, mods: string[] = [], button = 'left') => {
      const at = await centre(row(id))
      await ev(`(w, core, a) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y, modifiers: a.mods }); wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: a.button, clickCount: 1, modifiers: a.mods }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: a.button, clickCount: 1, modifiers: a.mods }); return 1 }`, { ...at, mods, button })
    }
    const rows = () => chrome<string[]>(`[...new Set([...document.querySelectorAll('.dock [data-testid="tab-row"][data-selected="true"]')].map((e) => e.dataset.dndRow))]`)
    const bar = () => chrome<string[]>(`[...document.querySelectorAll('[data-testid="strip-tab"][data-selected="true"]')].map((e) => e.dataset.tabId)`)

    await click(a)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(a)
    await click(c, ['shift'])
    await expect.poll(rows).toEqual([a, b, c])
    // The same tabs are selected in the tab bar, and nothing navigated.
    expect(await bar()).toEqual([a, b, c])
    expect(await ev<string>('(w, core) => core.model.activeTabId')).toBe(a)
    await click(d, ['meta'])
    await expect.poll(rows).toEqual([a, b, c, d])

    await click(b, [], 'right')
    await expect.poll(() => ev<string[] | null>('w => w.testMenu ? w.testMenu.items.map((i) => i.label) : null')).toEqual([
      'New tab group with these 4 tabs',
      'New folder with these 4 tabs',
      'Move to group or folder',
      'Copy links of these 4 tabs',
      'Close these 4 tabs',
      'Clear selection',
    ])
    const before = await app.evaluate(({ clipboard }) => clipboard.readText())
    try {
      await ev('w => { w.testMenu.pick([3]); return 1 }')
      await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe([page('A'), page('B'), page('C'), page('D')].join('\n'))
    } finally {
      await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), before)
    }
    await click(b, [], 'right')
    await expect.poll(() => ev<number>('w => w.testMenu ? w.testMenu.items.length : 0')).toBe(6)
    await ev('w => { w.testMenu.pick([0]); return 1 }')
    await expect.poll(() => ev<{ group: boolean; n: number }[]>(`(w, core) => core.model.folders.map((f) => ({ group: !!f.group, n: core.model.openTabs.filter((t) => t.folderId === f.id).length }))`)).toEqual([{ group: true, n: 4 }])
    await expect.poll(rows).toEqual([])
  } finally {
    await app.close()
  }
})
