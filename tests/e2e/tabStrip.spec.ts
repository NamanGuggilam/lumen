/**
 * Tabs across the top (tabs.layout = 'horizontal'): the tab bar above the page card, tab groups (chips that collapse),
 * and saved folders that live in the sidebar and open in the bar as a group.
 */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('top tab bar: always there; tabs, groups, folders from the sidebar, and the sidebar listing tabs or not', async () => {
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(`<title>${(q.url ?? '/').slice(1) || 'Home'}</title>page`)
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabstrip-'), startUrl: `${base}/Home` })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    const invoke = <T = unknown>(channel: string, payload?: unknown) => chrome<T>(`window.browserAPI.invoke(${JSON.stringify(channel)}${payload === undefined ? '' : ', ' + JSON.stringify(payload)})`)
    // The bar as a list: tabs by name (background tabs load lazily, so names come from their ids), chips in brackets.
    const names: Record<string, string> = {}
    const strip = async () =>
      (
        await chrome<string[]>(
          `[...document.querySelectorAll('[data-testid="tab-strip"] [data-testid="strip-tab"], [data-testid="tab-strip"] [data-testid="strip-chip"]')].map((e) => e.dataset.testid === 'strip-chip' ? '[' + (e.querySelector('.ts-chip-name')?.textContent ?? '') + (e.dataset.open === 'true' ? '' : ' closed') + ']' : (e.dataset.locked ? '*' : '') + e.dataset.tabId)`,
        )
      ).map((x) => (x.startsWith('[') ? x : (x.startsWith('*') ? '*' : '') + (names[x.replace('*', '')] ?? x)))
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    // Dock the sidebar so it renders in the chrome view.
    await ev(`w => { if (w.edgeView('left').mode !== 'pinned') { w.run('sidebar.toggle'); w.run('sidebar.toggle') } }`)
    await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    const mk = (t: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, `${base}/${t}`)
    const [a, b, c, d] = [await mk('A'), await mk('B'), await mk('C'), await mk('D')]
    Object.assign(names, { [home]: 'Home', [a]: 'A', [b]: 'B', [c]: 'C', [d]: 'D' })

    // 1. The bar is always there, also while the sidebar lists the tabs (the default): the page starts below it.
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="tab-strip"]')`)).toBe(true)
    const inset = await ev<number>('(w, core) => core.settings.appearance.pageInset')
    const yBar = await ev<number>('w => w.contentRect.y')
    expect(yBar).toBe(inset + 1 + 40)
    expect(await strip()).toEqual(['Home', 'A', 'B', 'C', 'D'])
    expect(await chrome<number>(`document.querySelectorAll('.dock [data-testid="tab-row"]').length`)).toBeGreaterThan(4)
    expect(await chrome<string | null>(`document.querySelector('[data-testid="strip-layout"]').getAttribute('aria-pressed')`)).toBe('true')

    // 2. The sidebar's button: the sidebar stops listing tabs (Favorites and folders only); the bar and page stay put.
    await chrome(`document.querySelector('[data-testid="top-layout"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.settings.tabs.layout')).toBe('horizontal')
    expect(await ev<number>('w => w.contentRect.y')).toBe(yBar)
    await expect.poll(async () => {
      const card = await chrome<{ top: number; left: number; width: number; height: number }>(`(() => { const r = document.querySelector('.page-card').getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) } })()`)
      const c2 = await ev<{ x: number; y: number; width: number; height: number }>('w => w.contentRect')
      // The card's 1px border surrounds the native page view.
      return [card.top + 1, card.left + 1, card.width - 2, card.height - 2].join() === [c2.y, c2.x, c2.width, c2.height].join()
    }).toBe(true)
    expect(await ev<{ y: number }>('w => w.activeLive().view.getBounds()')).toMatchObject({ y: yBar })
    expect(await strip()).toEqual(['Home', 'A', 'B', 'C', 'D'])
    // The sidebar lists no loose tabs now.
    expect(await chrome<number>(`document.querySelectorAll('.dock [data-testid="tab-row"]').length`)).toBe(0)

    // 3. Click a tab in the bar; close one with its button.
    await chrome(`document.querySelector('[data-testid="strip-tab"][data-tab-id="${b}"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(b)
    await chrome(`document.querySelector('[data-testid="strip-tab"][data-tab-id="${d}"] [data-testid="strip-close"]').click(); 1`)
    await expect.poll(strip).toEqual(['Home', 'A', 'B', 'C'])

    // 4. A tab group (not a folder): a chip in the bar followed by its tabs; clicking the chip collapses it.
    const g = (await invoke<{ folderId: string }>('folder:create', { tabIds: [a, b], group: true, name: 'Work' })).folderId
    await expect.poll(strip).toEqual(['Home', '[Work]', 'A', 'B', 'C'])
    expect(await chrome<string | undefined>(`document.querySelector('[data-testid="strip-tab"][data-tab-id="${a}"]').dataset.group`)).toBe(g)
    // It is not listed among the sidebar's folders.
    expect(await chrome<number>(`document.querySelectorAll('.dock [data-testid="folder-row"]').length`)).toBe(0)
    await chrome(`document.querySelector('[data-testid="strip-chip"][data-folder-id="${g}"]').click(); 1`)
    await expect.poll(strip).toEqual(['Home', '[Work 2 closed]', 'C'])
    await chrome(`document.querySelector('[data-testid="strip-chip"][data-folder-id="${g}"]').click(); 1`)
    await expect.poll(strip).toEqual(['Home', '[Work]', 'A', 'B', 'C'])
    // Drop C after A (what a drag does): it joins the group at that spot.
    await invoke('tab:move', { tabId: c, parentId: null, folderId: g, index: 1 })
    await expect.poll(strip).toEqual(['Home', '[Work]', 'A', 'C', 'B'])
    // Recolour and save it as a folder: it now also lives in the sidebar.
    await invoke('folder:setStyle', { folderId: g, color: '#6b7f99', group: false })
    await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('.dock [data-testid="folder-title"]')].map((e) => e.firstChild.textContent)`)).toEqual(['Work'])
    expect(await ev<unknown>(`(w, core, id) => { const f = core.model.folders.find((x) => x.id === id); return { group: f.group ?? null, color: f.color } }`, g)).toEqual({ group: null, color: '#6b7f99' })

    // 5. A saved folder: closed, it is only in the sidebar; clicking it there opens its tabs in the bar.
    await chrome(`document.querySelector('.dock [data-testid="folder-row"]').click(); 1`)
    await expect.poll(strip, { timeout: 5000 }).toEqual(['Home'])
    expect(await chrome<string | null>(`document.querySelector('.dock [data-testid="folder-row"]').getAttribute('data-in-bar')`)).toBeNull()
    await chrome(`document.querySelector('.dock [data-testid="folder-row"]').click(); 1`)
    await expect.poll(strip, { timeout: 5000 }).toEqual(['Home', '[Work]', 'A', 'C', 'B'])
    expect(await chrome<string | null>(`document.querySelector('.dock [data-testid="folder-row"]').getAttribute('data-in-bar')`)).toBe('true')
    // Its tabs are not listed inline in the sidebar.
    expect(await chrome<number>(`document.querySelectorAll('.dock [data-testid="tab-row"]').length`)).toBe(0)

    // 6. A locked tab is an icon at the start of the bar.
    await invoke('tab:move', { tabId: home, pinned: true, index: 0 })
    await expect.poll(strip).toEqual(['*Home', '[Work]', 'A', 'C', 'B'])

    // 7. The bar's own button (and the command) make the sidebar list the tabs again; the bar stays.
    await chrome(`document.querySelector('[data-testid="strip-layout"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.settings.tabs.layout')).toBe('vertical')
    expect(await chrome<boolean>(`!!document.querySelector('[data-testid="tab-strip"]')`)).toBe(true)
    expect(await ev<number>('w => w.contentRect.y')).toBe(yBar)
    await expect.poll(() => chrome<number>(`document.querySelectorAll('.dock [data-testid="tab-row"]').length`)).toBeGreaterThan(2)
    // The open folder is expanded in place in the sidebar and still shown as a group in the bar.
    expect(await strip()).toEqual(['*Home', '[Work]', 'A', 'C', 'B'])
  } finally {
    await app.close()
    srv.close()
  }
})

test('a tab and the tabs opened from it are a group in the bar: a chip, one colour, and it collapses', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabfamily-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    const p = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page('Paper'))
    const mkChild = (t: string) => ev<string>(`(w, core, a) => core.model.createTab({ url: a.u, parentId: a.p, activate: false, intoFolder: false }).id`, { u: page(t), p })
    await mkChild('Ref 1')
    await mkChild('Ref 2')
    // The subpages in the model's own order.
    const [c1, c2] = await ev<string[]>(`(w, core, p) => core.model.openTabs.filter((t) => t.parentId === p).sort((x, y) => x.order - y.order).map((t) => t.id)`, p)
    const loose = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page('Other'))
    // The bar in order: f = the family's chip, then tab ids; a family member carries the chip's colour.
    const bar = () =>
      chrome<string[]>(
        `[...document.querySelectorAll('[data-testid="tab-strip"] [data-testid="strip-tab"], [data-testid="tab-strip"] [data-testid="strip-family"]')].map((e) => e.dataset.testid === 'strip-family' ? 'chip:' + e.dataset.parentId + ':' + e.dataset.open : e.dataset.tabId + (e.dataset.family ? ':' + e.style.getPropertyValue('--chip') : ''))`,
      )
    const colour = await chrome<string>(`document.querySelector('[data-testid="strip-family"]')?.style.getPropertyValue('--chip') ?? ''`)
    await expect.poll(bar).toEqual([home, `chip:${p}:true`, `${p}:${colour}`, `${c1}:${colour}`, `${c2}:${colour}`, loose])
    expect(colour).toMatch(/^#[0-9a-f]{6}$/i)
    if (process.env.LUMEN_SHOT) await new Promise((r) => setTimeout(r, 600)) // let the tabs finish growing in
    if (process.env.LUMEN_SHOT) require('node:fs').writeFileSync(process.env.LUMEN_SHOT, Buffer.from(await ev<string>(`async (w) => (await w.chrome.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))

    // A real click on the chip collapses the family to the chip alone (name and count); again expands it.
    const clickChip = async () => {
      // The bar moves (tabs grow in and shrink away): click once it is still.
      await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
      const at = await chrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('[data-testid="strip-family"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
      await ev(`(w, core, a) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y }); wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'left', clickCount: 1 }); return 1 }`, at)
    }
    await clickChip()
    await expect.poll(bar).toEqual([home, `chip:${p}:false`, loose])
    expect(await chrome<string>(`document.querySelector('[data-testid="strip-family"] .ts-chip-count').textContent.trim()`)).toBe('3') // the tab's name (not loaded yet here), then how many
    await clickChip()
    await expect.poll(bar).toEqual([home, `chip:${p}:true`, `${p}:${colour}`, `${c1}:${colour}`, `${c2}:${colour}`, loose])
  } finally {
    await app.close()
  }
})

test('the bar moves: a new tab grows in, a closed one shrinks away, the active tab joins the card, a Space switch slides', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabmotion-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    const tabEl = (id: string) => `document.querySelector('[data-tab-id="${id}"]')`
    // The tab that was there when the bar was first drawn does not animate.
    await expect.poll(() => chrome<boolean>(`!!${tabEl(home)}`)).toBe(true)
    expect(await chrome<boolean>(`${tabEl(home)}.classList.contains('enter')`)).toBe(false)

    // The active tab reaches the page card: its foot is on the card's top edge, and it is taller than the others.
    await new Promise((r) => setTimeout(r, 100))
    const a = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page('A'))
    // A tab opened later grows in.
    await expect.poll(() => chrome<boolean>(`!!${tabEl(a)} && ${tabEl(a)}.classList.contains('enter')`)).toBe(true)
    await expect.poll(() => chrome<number>(`${tabEl(a)}.getAnimations().length`)).toBe(0)
    const geo = await chrome<{ foot: number; card: number; tall: number; other: number }>(
      `(() => { const t = ${tabEl(home)}.getBoundingClientRect(), o = ${tabEl(a)}.getBoundingClientRect(), c = document.querySelector('.page-card').getBoundingClientRect(); return { foot: t.bottom, card: c.top, tall: t.height, other: o.height } })()`,
    )
    expect(geo.foot).toBe(geo.card + 1) // over the card's 1px edge
    expect(geo.tall).toBeGreaterThan(geo.other)
    expect(await chrome<string>(`getComputedStyle(${tabEl(home)}.querySelector('.ts-flare')).display`)).toBe('block')
    expect(await chrome<string>(`getComputedStyle(${tabEl(a)}.querySelector('.ts-flare')).display`)).toBe('none')

    // A closed tab stays drawn while it shrinks (not counted as a tab, not clickable), then is gone.
    await ev(`(w, core, id) => { core.model.closeTab(id); return 1 }`, a)
    await expect.poll(() => chrome<string | null>(`${tabEl(a)}?.dataset.testid ?? null`)).toBe('strip-ghost')
    expect(await chrome<string>(`getComputedStyle(${tabEl(a)}).pointerEvents`)).toBe('none')
    await expect.poll(() => chrome<boolean>(`!!${tabEl(a)}`)).toBe(false)
    expect(await chrome<number>(`document.querySelectorAll('[data-testid="strip-tab"]').length`)).toBe(1)

    // A Space switch: the Space colour is a transition (the wash), the new Space's tabs slide in from its side, and
    // none of them grows in one by one.
    expect(await chrome<string>(`getComputedStyle(document.querySelector('.shell')).transitionProperty`)).toContain('--space-tint')
    const second = await ev<string>(`(w, core) => { const s = core.model.createSpace({ name: 'Two', color: '#6b7f99' }); core.model.createTab({ spaceId: s.id, url: 'about:blank', activate: false }); core.model.activateSpace(s.id); return s.id }`)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeSpaceId')).toBe(second)
    await expect.poll(() => chrome<string | null>(`document.querySelector('.ts-scroll')?.dataset.swap ?? null`)).toBe('1')
    expect(await chrome<number>(`document.querySelectorAll('.ts-tab.enter').length`)).toBe(0)
  } finally {
    await app.close()
  }
})

test('a tab you have not been on for days fades and narrows in the bar and fades in the sidebar; the setting turns it off', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-tabage-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const mk = (t: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page(t))
    const fresh = await mk('Fresh')
    const old = await mk('Old')
    // Old was last visited 5 days ago (fading starts after 2, full at 8): half faded. A rename pushes the change out.
    await ev(`(w, core, id) => { core.model.getTab(id).lastFocusedAt = Date.now() - 5 * 86400000; core.model.renameTab(id, 'Old one'); return 1 }`, old)
    const look = (id: string) => chrome<{ age: string | null; width: number; opacity: number } | null>(`(() => { const e = document.querySelector('[data-testid="strip-tab"][data-tab-id="${id}"]'); if (!e) return null; return { age: e.dataset.age ?? null, width: Math.round(e.getBoundingClientRect().width), opacity: Number(getComputedStyle(e).opacity) } })()`)
    await expect.poll(async () => (await look(old))?.age).toBe('0.50')
    await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
    const [o, f] = [(await look(old))!, (await look(fresh))!]
    expect(f.age).toBeNull()
    expect(o.opacity).toBeCloseTo(0.75, 1)
    expect(o.width).toBeLessThan(f.width)
    // Going to it makes it fresh again.
    await ev(`(w, core, id) => { w.activateTab ? w.activateTab(id) : core.model.activateTab(id); return 1 }`, old)
    await expect.poll(async () => (await look(old))?.age ?? null).toBeNull()
    // Off in Settings: nothing fades.
    await ev(`(w, core, id) => { w.activateTab ? w.activateTab(id) : core.model.activateTab(id); return 1 }`, fresh)
    await ev(`(w, core, id) => { core.model.getTab(id).lastFocusedAt = Date.now() - 30 * 86400000; core.model.renameTab(id, 'Old again'); return 1 }`, old)
    await expect.poll(async () => (await look(old))?.age).toBe('1.00')
    await ev(`(w, core) => { core.setSettings({ tabs: { fadeIdle: false } }); return 1 }`)
    await expect.poll(async () => (await look(old))?.age ?? null).toBeNull()
  } finally {
    await app.close()
  }
})
