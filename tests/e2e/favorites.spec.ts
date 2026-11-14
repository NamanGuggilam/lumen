/**
 * Arc-style Favorites at the top of the tab column + the URL pill. Docked sidebar in the chrome view; drives the
 * real DOM through `executeJavaScript` and the real IPC (`window.browserAPI`).
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let server: Server
let base = ''
let userData = ''

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const name = (req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root'
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${name}</title>${name}`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  userData = freshUserData('lumen-fav-')
  await launch()
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

async function launch() {
  app = await launchLumen({ userData, startUrl: base + '/home' })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  // Dock the sidebar (press = peek, press again = pinned) so it renders in the chrome view (a relaunch may restore it docked).
  if ((await app.evaluate(() => (globalThis as any).__lumen.focused().edgeView('left').mode)) !== 'pinned') {
    await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
    await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  }
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().edgeView('left').mode)).toBe('pinned')
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"]').length`)).toBeGreaterThan(0)
}

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const invoke = <T = number>(channel: string, payload?: unknown) =>
  chrome<T>(`window.browserAPI.invoke(${JSON.stringify(channel)}${payload === undefined ? '' : ', ' + JSON.stringify(payload)}).then((r) => r ?? 1)`)

interface Fav {
  id: string
  title: string
  url: string
  order: number
  tabId: string | null
  away: boolean
  profileId: string
}
const favorites = () => ev<Fav[]>('w => w.snapshot().favorites ?? []')
const spaces = () => ev<{ id: string; name: string; kind?: string; profileId?: string; private?: boolean }[]>('w => w.snapshot().spaces')
const normal = async () => (await spaces()).filter((s) => s.kind !== 'inbox' && s.kind !== 'quick')
const tabInfo = (id: string) => ev<{ spaceId: string; url: string; favoriteId?: string; pinned: boolean } | null>(`(w, core) => core.model.getTab(${JSON.stringify(id)}) ?? null`)
const activeTabId = () => ev<string | null>('w => w.snapshot().activeTabId')
/** A background tab with a fixed visible title (an unloaded tab would show its URL). */
const mkTab = (title: string, path: string, opts: { spaceId?: string; activate?: boolean } = {}) =>
  ev<string>(
    `(w, core) => { const t = core.model.createTab({ url: ${JSON.stringify(base)} + ${JSON.stringify(path)}, activate: ${opts.activate ?? false}${opts.spaceId ? `, spaceId: ${JSON.stringify(opts.spaceId)}` : ''} }); core.model.renameTab(t.id, ${JSON.stringify(title)}); return t.id }`,
  )
const rowTitles = () => chrome<string[]>(`[...document.querySelectorAll('[data-testid="tab-row"] .sb-title')].map((e) => e.textContent)`)
// Neighbour Space panes (kept mounted for swipes) carry their own copy of the grid: count the current pane's.
const tileCount = () => chrome<number>(`document.querySelectorAll('.sb-cur [data-testid="fav-tile"]').length`)
// Context menus are native; under LUMEN_TEST main keeps the open one in w.testMenu instead of popping it up.
const menuLabels = async () => {
  await expect.poll(() => ev<boolean>('w => !!w.testMenu')).toBe(true)
  return ev<string[]>(`w => w.testMenu.items.map((i) => i.label)`)
}
const contextMenuOn = (selector: string) =>
  chrome(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + 8, clientY: r.y + 8 })); return 1 })()`)
const clickMenu = async (label: string) => {
  await expect.poll(() => ev<boolean>('w => !!w.testMenu')).toBe(true)
  return ev(`w => { const m = w.testMenu; m.pick([m.items.findIndex((i) => i.label === ${JSON.stringify(label)})]); return 1 }`)
}
const rowId = (title: string) =>
  chrome<string | null>(`(() => { const r = [...document.querySelectorAll('[data-testid="tab-row"]')].find((r) => r.querySelector('.sb-title')?.textContent === ${JSON.stringify(title)}); return r ? r.dataset.dndRow : null })()`)
const tileFor = (favId: string) => `[data-testid="fav-tile"][data-fav-id="${favId}"]`

let a = ''
let b = ''
let personal: string
let personalB: string
let otherSpace: string
let privateSpace: string

test('add via the tab menu: the tab leaves the list and becomes a tile with no title text', async () => {
  const sp = await normal()
  personal = sp[0]!.id
  await invoke('space:activate', { spaceId: personal })
  a = await mkTab('Alpha page', '/alpha')
  b = await mkTab('Beta page', '/beta')
  await expect.poll(rowTitles).toContain('Alpha page')
  const rid = await rowId('Alpha page')
  await contextMenuOn(`[data-dnd-row="${rid}"]`)
  expect(await menuLabels()).toContain('Pin Tab (to the top)')
  await clickMenu('Pin Tab (to the top)')
  await expect.poll(async () => (await favorites()).length).toBe(1)
  const [fav] = await favorites()
  expect(fav).toMatchObject({ tabId: a, url: base + '/alpha', away: false })
  expect((await tabInfo(a))!.favoriteId).toBe(fav!.id)
  await expect.poll(rowTitles).not.toContain('Alpha page') // lives in the tile, not in the Tabs list
  const tile = await chrome<{ text: string; tip: string; hasTitleEl: boolean; w: number; h: number }>(`(() => {
    const t = document.querySelector('[data-testid="fav-tile"]'); const r = t.getBoundingClientRect()
    return { text: t.textContent.trim(), tip: t.dataset.tip, hasTitleEl: !!t.querySelector('.sb-title'), w: r.width, h: r.height }
  })()`)
  expect(tile.text).toBe('')
  expect(tile.hasTitleEl).toBe(false)
  expect(tile.tip).toBe('Alpha page') // the title is the hover tooltip
  expect(tile.w).toBeGreaterThan(40)
})

test('add via the shortcut command (tab.favorite toggles on the active tab)', async () => {
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(b)})`)
  await ev(`w => w.run('tab.favorite')`)
  await expect.poll(async () => (await favorites()).length).toBe(2)
  expect((await tabInfo(b))!.favoriteId).toBeTruthy()
  await ev(`w => w.run('tab.favorite')`) // toggles off
  await expect.poll(async () => (await favorites()).length).toBe(1)
  expect((await tabInfo(b))!.favoriteId).toBeUndefined()
  await ev(`w => w.run('tab.favorite')`)
  await expect.poll(async () => (await favorites()).length).toBe(2)
})

test('tiles: three per row at the default width, more rows beyond', async () => {
  await invoke('favorites:add', { url: base + '/gamma', title: 'Gamma' })
  await expect.poll(tileCount).toBe(3)
  const tops = () => chrome<number[]>(`[...document.querySelectorAll('.sb-cur [data-testid="fav-tile"]')].map((t) => Math.round(t.getBoundingClientRect().top))`)
  expect(new Set(await tops()).size).toBe(1) // one row of three
  await invoke('favorites:add', { url: base + '/delta', title: 'Delta' })
  await expect.poll(tileCount).toBe(4)
  const t = await tops()
  expect(new Set(t).size).toBe(2) // the fourth wraps
  expect(t.filter((x) => x === t[0]).length).toBe(3)
  // The grid sits under the Space name (owner: pinned below the name, SigmaOS/Arc-style), below the URL pill.
  const order = await chrome<boolean>(`(() => {
    const top = (s) => document.querySelector(s).getBoundingClientRect().top
    return top('[data-testid="url-pill"]') < top('[data-testid="space-name"]') && top('[data-testid="space-name"]') < top('[data-testid="favorites"]')
  })()`)
  expect(order).toBe(true)
})

test('shared by Spaces of one profile; absent in another profile and in private Spaces', async () => {
  const ids = await ev<{ b: string; other: string; priv: string }>(`(w, core) => {
    const school = core.profiles.create({ name: 'School' })
    const b = core.model.createSpace({ name: 'Second', color: '#112233' })
    const other = core.model.createSpace({ name: 'Other', color: '#112233', profileId: school.id })
    const priv = core.model.createSpace({ name: 'Scratch', color: '#112233', private: true })
    return { b: b.id, other: other.id, priv: priv.id }
  }`)
  personalB = ids.b
  otherSpace = ids.other
  privateSpace = ids.priv
  const before = (await favorites()).map((f) => f.id)
  await invoke('space:activate', { spaceId: personalB })
  await expect.poll(tileCount).toBe(4)
  expect((await favorites()).map((f) => f.id)).toEqual(before)
  await invoke('space:activate', { spaceId: otherSpace })
  await expect.poll(tileCount).toBe(0)
  expect(await favorites()).toEqual([])
  await invoke('space:activate', { spaceId: privateSpace })
  await expect.poll(tileCount).toBe(0)
  // A private Space refuses: no favorites, with an explanation toast.
  const pt = await mkTab('Secret', '/secret', { spaceId: privateSpace })
  const r = await invoke<{ favoriteId: string | null }>('favorites:add', { tabId: pt })
  expect(r.favoriteId).toBeNull()
  expect((await tabInfo(pt))!.favoriteId).toBeUndefined()
  expect(await ev<string[]>('(w, core) => core.toasts.map((t) => t.text)')).toContain("Private Spaces can't pin sites")
  await invoke('space:activate', { spaceId: personal })
  await expect.poll(tileCount).toBe(4)
})

test('click: focuses the favorite\'s tab (it follows you across Spaces of the profile) or opens its home URL', async () => {
  const favs = await favorites()
  const alpha = favs.find((f) => f.title === 'Alpha page')!
  // Its tab is in `personal`; from the other Space of the profile the click brings it along and focuses it.
  await invoke('space:activate', { spaceId: personalB })
  await expect.poll(tileCount).toBe(4)
  await chrome(`document.querySelector(${JSON.stringify(tileFor(alpha.id))}).click()`)
  await expect.poll(activeTabId).toBe(a)
  expect((await tabInfo(a))!.spaceId).toBe(personalB)
  await expect.poll(() => chrome<boolean>(`document.querySelector(${JSON.stringify(tileFor(alpha.id))}).classList.contains('active')`)).toBe(true)
  // A sleeping favorite (no tab yet) opens its home URL in a new tab that belongs to the tile, not the list.
  const gamma = favs.find((f) => f.url.endsWith('/gamma'))!
  expect(gamma.tabId).toBeNull()
  const tabsBefore = await ev<number>('(w, core) => core.model.tabs.length')
  await chrome(`document.querySelector(${JSON.stringify(tileFor(gamma.id))}).click()`)
  await expect.poll(async () => (await favorites()).find((f) => f.id === gamma.id)!.tabId).not.toBeNull()
  expect(await ev<number>('(w, core) => core.model.tabs.length')).toBe(tabsBefore + 1)
  const g = (await favorites()).find((f) => f.id === gamma.id)!
  expect(await tabInfo(g.tabId!)).toMatchObject({ favoriteId: gamma.id, url: base + '/gamma', spaceId: personalB })
  expect(await activeTabId()).toBe(g.tabId)
  expect(await rowTitles()).not.toContain('gamma')
  // Clicking again does not open a second tab.
  await chrome(`document.querySelector(${JSON.stringify(tileFor(gamma.id))}).click()`)
  expect(await ev<number>('(w, core) => core.model.tabs.length')).toBe(tabsBefore + 1)
})

test('navigate away: "Back to <domain>" on the tile and in its menu restores the home URL', async () => {
  const gamma = (await favorites()).find((f) => f.url.endsWith('/gamma'))!
  await ev(`(w) => w.navigate(${JSON.stringify(base + '/elsewhere')}, { tabId: ${JSON.stringify(gamma.tabId)} })`)
  await expect.poll(async () => (await favorites()).find((f) => f.id === gamma.id)!.away).toBe(true)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('${tileFor(gamma.id)} [data-testid="fav-back"]')`)).toBe(true)
  // The tile's menu offers "Back to 127.0.0.1" (enabled while away).
  await contextMenuOn(tileFor(gamma.id))
  expect(await menuLabels()).toEqual(['Back to 127.0.0.1', 'Unpin'])
  expect(await ev<boolean>(`w => !!w.testMenu.items[0].disabled`)).toBe(false)
  await ev('w => { w.testMenu.pick(null); return 1 }')
  await chrome(`document.querySelector('${tileFor(gamma.id)} [data-testid="fav-back"]').click()`)
  await expect.poll(async () => (await favorites()).find((f) => f.id === gamma.id)!.away).toBe(false)
  expect((await tabInfo(gamma.tabId!))!.url).toBe(base + '/gamma')
  await expect.poll(() => ev<string>(`(w) => w.views.get(${JSON.stringify(gamma.tabId)})?.wc.getURL() ?? ''`)).toBe(base + '/gamma')
  // Through the menu entry as well.
  await ev(`(w) => w.navigate(${JSON.stringify(base + '/again')}, { tabId: ${JSON.stringify(gamma.tabId)} })`)
  await expect.poll(async () => (await favorites()).find((f) => f.id === gamma.id)!.away).toBe(true)
  await contextMenuOn(tileFor(gamma.id))
  await clickMenu('Back to 127.0.0.1')
  await expect.poll(async () => (await favorites()).find((f) => f.id === gamma.id)!.away).toBe(false)
})

test('reorder by dragging within the grid; drag out removes', async () => {
  const drag = (fromId: string, toId: string, side: 'before' | 'after') =>
    chrome(`(() => {
      const from = document.querySelector(${JSON.stringify(tileFor(fromId))}); const to = document.querySelector(${JSON.stringify(tileFor(toId))})
      const f = from.getBoundingClientRect(); const t = to.getBoundingClientRect()
      const at = (x, y, type, target = window) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, button: 0, clientX: x, clientY: y }))
      const fx = f.x + f.width / 2; const fy = f.y + f.height / 2
      const tx = ${side === 'before' ? 't.x + 4' : 't.right - 4'}; const ty = t.y + t.height / 2
      from.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, button: 0, clientX: fx, clientY: fy }))
      at(fx + 10, fy + 2, 'pointermove'); at(tx, ty, 'pointermove'); at(tx, ty, 'pointerup'); return 1
    })()`)
  // By id: the previous test's Back navigation may still be updating a title ("again" → "gamma").
  const order = async () => (await favorites()).map((f) => f.id)
  const before = await order()
  expect(before).toHaveLength(4)
  const last = (await favorites()).at(-1)!
  const first = (await favorites())[0]!
  await drag(last.id, first.id, 'before')
  await expect.poll(order).toEqual([before[3]!, before[0]!, before[1]!, before[2]!])
  // The IPC path does the same.
  await invoke('favorites:move', { id: last.id, index: 3 })
  await expect.poll(order).toEqual(before)
  // Drag a tile out of the grid (over the tab list): it is removed and its tab returns to the list.
  const gamma = (await favorites()).find((f) => f.url.endsWith('/gamma'))!
  const gammaTab = gamma.tabId!
  await chrome(`(() => {
    const from = document.querySelector(${JSON.stringify(tileFor(gamma.id))}); const f = from.getBoundingClientRect()
    const body = document.querySelector('.sb-body').getBoundingClientRect()
    const x = body.x + 40; const y = body.y + body.height / 2
    const fire = (type, cx, cy, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, button: 0, clientX: cx, clientY: cy }))
    fire('pointerdown', f.x + 10, f.y + 10, from); fire('pointermove', f.x + 20, f.y + 14, window); fire('pointermove', x, y, window); fire('pointerup', x, y, window); return 1
  })()`)
  await expect.poll(async () => (await favorites()).length).toBe(3)
  expect((await tabInfo(gammaTab))!.favoriteId).toBeUndefined()
  await expect.poll(rowTitles).toContain('gamma')
})

test('remove via the menu; a dragged-in tab becomes a favorite at the drop slot', async () => {
  const delta = (await favorites()).find((f) => f.url.endsWith('/delta'))!
  await contextMenuOn(tileFor(delta.id))
  await clickMenu('Unpin')
  await expect.poll(async () => (await favorites()).length).toBe(2)
  // Drag a list row into the grid.
  const t = await mkTab('Dragged page', '/dragged')
  await expect.poll(rowTitles).toContain('Dragged page')
  const rid = await rowId('Dragged page')
  await chrome(`(async () => {
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const row = document.querySelector('[data-dnd-row="${rid}"]'); const r = row.getBoundingClientRect()
    const grid = document.querySelector('[data-testid="favorites"]').getBoundingClientRect()
    const fire = (type, x, y, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, button: 0, clientX: x, clientY: y }))
    fire('pointerdown', r.x + 30, r.y + 8, row); fire('pointermove', r.x + 40, r.y - 6, window); await frames(); fire('pointermove', grid.x + 6, grid.y + grid.height / 2, window); await frames(); fire('pointerup', grid.x + 6, grid.y + grid.height / 2, window); return 1
  })()`)
  await expect.poll(async () => (await favorites()).length).toBe(3)
  expect((await tabInfo(t))!.favoriteId).toBeTruthy()
  expect((await favorites())[0]!.tabId).toBe(t) // dropped on the left half of the first tile
})

test('favorites are never auto-archived, even long unfocused', async () => {
  const favs = (await favorites()).filter((f) => f.tabId)
  expect(favs.length).toBeGreaterThan(0)
  const ids = favs.map((f) => f.tabId!)
  const archived = await ev<string[]>(`(w, core) => {
    core.model.applyLastFocused(core.model.tabs.map((t) => ({ id: t.id, lastFocusedAt: 1 })))
    return core.runArchive([core.model.activeTabId].filter(Boolean), [])
  }`)
  for (const id of ids) expect(archived).not.toContain(id)
  for (const id of ids) expect(await tabInfo(id)).not.toBeNull()
  expect(archived.length).toBeGreaterThan(0) // ordinary stale tabs did archive: the sweep ran
})

test('URL pill: domain with a warning (http) or lock (https); click opens the address bar; setting hides it', async () => {
  await invoke('space:activate', { spaceId: personal })
  const tab = await mkTab('Pill page', '/pill', { activate: true })
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="url-pill"]')?.textContent ?? ''`)).toBe('127.0.0.1')
  expect(await chrome<string>(`document.querySelector('[data-testid="url-pill"]').dataset.secure`)).toBe('false')
  expect(await chrome<boolean>(`!!document.querySelector('[data-testid="url-pill"] svg')`)).toBe(true)
  await ev(`(w, core) => core.model.updateTabMeta(${JSON.stringify(tab)}, { url: 'https://example.com/page' })`)
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="url-pill"]')?.textContent ?? ''`)).toBe('example.com')
  expect(await chrome<string>(`document.querySelector('[data-testid="url-pill"]').dataset.secure`)).toBe('true')
  await chrome(`document.querySelector('[data-testid="url-pill"]').click()`)
  await expect.poll(() => ev<string>('w => w.overlayHost.kind')).toBe('url')
  await ev(`w => w.run('urlBar.open')`) // toggle closed
  await expect.poll(() => ev<string>('w => w.overlayHost.kind')).not.toBe('url')
  await invoke('settings:set', { patch: { sidebar: { showUrlPill: false } } })
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="url-pill"]')`)).toBe(false)
  await invoke('settings:set', { patch: { sidebar: { showUrlPill: true } } })
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="url-pill"]')`)).toBe(true)
  await ev(`(w, core) => { core.model.updateTabMeta(${JSON.stringify(tab)}, { url: ${JSON.stringify(base + '/pill')} }) }`)
})

test('persistence: favorites, their order and their tabs survive a relaunch', async () => {
  const before = (await favorites()).map((f) => ({ title: f.title, url: f.url, hasTab: !!f.tabId }))
  expect(before.length).toBeGreaterThan(0)
  // The Space that holds the favorite tabs must be the active one after the relaunch (the profile's list shows there).
  await ev(`(w, core) => core.flush()`)
  await app.close()
  await launch()
  const after = (await favorites()).map((f) => ({ title: f.title, url: f.url, hasTab: !!f.tabId }))
  expect(after).toEqual(before)
  await expect.poll(tileCount).toBe(before.length)
  for (const f of await favorites()) if (f.tabId) expect((await tabInfo(f.tabId))!.favoriteId).toBe(f.id)
  expect(otherSpace && privateSpace).toBeTruthy()
})
