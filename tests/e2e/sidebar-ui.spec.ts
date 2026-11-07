/**
 * Two-column sidebar (Space rail + tab column), docked in the chrome view. Drives the real DOM through
 * `executeJavaScript` and the real IPC (`window.browserAPI` in the chrome view).
 *
 * Assertions that need main-side work not merged yet (folder:*, space:restore toast, extensions:pinToSpace /
 * setSpaces, the sidebar's width including the rail) are `test.fixme`; each says what it waits for.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen, openSettings } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication

const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`

test.beforeAll(async () => {
  app = await launchLumen({ userData: freshUserData('lumen-sbui-'), startUrl: page('Home') })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  // Dock the sidebar (press = peek, press again = pinned) so it renders in the chrome view.
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().edgeView('left').mode)).toBe('pinned')
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"]').length`)).toBeGreaterThan(0)
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const invoke = (channel: string, payload?: unknown) =>
  chrome(`window.browserAPI.invoke(${JSON.stringify(channel)}${payload === undefined ? '' : ', ' + JSON.stringify(payload)}).then(() => 1)`)
const spaces = () => ev<{ id: string; name: string; color: string; icon?: string; kind?: string }[]>('w => w.snapshot().spaces')
const normal = async () => (await spaces()).filter((s) => s.kind !== 'inbox' && s.kind !== 'quick')
const hexToRgb = (h: string) => `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')})`
const rows = () => chrome<string[]>(`[...document.querySelectorAll('[data-testid="tab-row"] .sb-title')].map((e) => e.textContent)`)
const rowId = (title: string) =>
  chrome<string | null>(`(() => { const r = [...document.querySelectorAll('[data-testid="tab-row"]')].find((r) => r.querySelector('.sb-title')?.textContent === ${JSON.stringify(title)}); return r ? r.dataset.dndRow : null })()`)
/** A background tab shown under a fixed name (unloaded tabs would otherwise show their data: URL). */
const mkTab = (title: string, extra = '') =>
  ev<string>(`(w, core) => { const t = core.model.createTab({ url: ${JSON.stringify(page('x'))}, activate: false${extra} }); core.model.renameTab(t.id, ${JSON.stringify(title)}); return t.id }`)
/** Fill an input the way React expects, then press a key on it. */
const typeInto = (selector: string, value: string, key?: string) =>
  chrome(`(() => {
    const i = document.querySelector(${JSON.stringify(selector)})
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)})
    i.dispatchEvent(new Event('input', { bubbles: true }))
    ${key ? `i.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }))` : ''}
    return 1
  })()`)

test('rail: one circle per Space, in order, in each Space colour; the active one has the ring', async () => {
  const want = await normal()
  const got = await chrome<{ id: string; dot: string; bg: string; active: boolean; selected: string; shadow: string }[]>(`
    [...document.querySelectorAll('[data-testid="rail-space"]')].map((b) => ({
      id: b.dataset.spaceId, dot: b.style.getPropertyValue('--dot'), bg: getComputedStyle(b.querySelector('.sb-rail-dot')).backgroundColor,
      active: b.classList.contains('active'), selected: b.getAttribute('aria-selected'), shadow: getComputedStyle(b).boxShadow,
    }))`)
  expect(got.map((g) => g.id)).toEqual(want.map((s) => s.id))
  want.forEach((s, i) => {
    expect(got[i]!.dot.trim().toLowerCase()).toBe(s.color.toLowerCase())
    expect(got[i]!.bg).toBe(hexToRgb(s.color))
  })
  const activeId = await ev<string>('w => w.snapshot().activeSpaceId')
  expect(got.filter((g) => g.active).map((g) => g.id)).toEqual([activeId])
  expect(got.find((g) => g.active)!.selected).toBe('true')
  expect(got.find((g) => g.active)!.shadow).not.toBe('none')
  expect(got.filter((g) => !g.active).every((g) => g.selected === 'false')).toBe(true)
})

test('rail: the tooltip carries the Space name; clicking switches Space', async () => {
  const want = await normal()
  const tips = await chrome<string[]>(`[...document.querySelectorAll('[data-testid="rail-space"]')].map((b) => b.dataset.tip)`)
  expect(tips).toEqual(want.map((s) => s.name))
  const other = want.find((s) => s.id !== want[0]!.id)!
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${other.id}"]').click()`)
  await expect.poll(() => ev<string>('w => w.snapshot().activeSpaceId')).toBe(other.id)
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="rail-space"].active').dataset.spaceId`)).toBe(other.id)
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${want[0]!.id}"]').click()`)
  await expect.poll(() => ev<string>('w => w.snapshot().activeSpaceId')).toBe(want[0]!.id)
})

test('rail: Quick Search, Inbox and Settings sit at the bottom, Settings last', async () => {
  await invoke('inbox:open')
  await invoke('space:activate', { spaceId: (await normal())[0]!.id })
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="rail-inbox"]')`)).toBe(true)
  const pos = await chrome<Record<string, number | string>>(`(() => {
    const top = (s) => document.querySelector(s).getBoundingClientRect().top
    const spaces = [...document.querySelectorAll('[data-testid="rail-space"]')]
    return {
      lastSpace: spaces.at(-1).getBoundingClientRect().bottom, add: top('[data-testid="rail-add"]'),
      quick: top('[data-testid="rail-quick"]'), inbox: top('[data-testid="rail-inbox"]'), settings: top('[data-testid="rail-settings"]'),
      quickTip: document.querySelector('[data-testid="rail-quick"]').dataset.tip,
      height: document.querySelector('[data-testid="space-rail"]').getBoundingClientRect().height,
      bottom: document.querySelector('[data-testid="rail-settings"]').getBoundingClientRect().bottom,
    }
  })()`)
  expect(pos.quick!).toBeGreaterThan(pos.lastSpace as number)
  expect(pos.quick!).toBeLessThan(pos.inbox as number)
  expect(pos.inbox!).toBeLessThan(pos.settings as number)
  expect(pos.add!).toBeLessThan(pos.quick as number)
  expect(pos.bottom as number).toBeGreaterThan((pos.height as number) * 0.9) // pinned to the bottom of the rail
  expect(pos.quickTip).toMatch(/^Quick Search\s+.*K$/)
})

test('rail width is the --rail-width token', async () => {
  const w = await chrome<{ rail: number; token: number }>(`({
    rail: document.querySelector('[data-testid="space-rail"]').getBoundingClientRect().width,
    token: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-width')),
  })`)
  expect(w.rail).toBe(w.token)
  expect(w.token).toBe(48)
})

test('header: back / forward / reload, Space name, +, profile avatar', async () => {
  const name = await ev<string>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).name')
  const h = await chrome<Record<string, unknown>>(`(() => {
    const q = (s) => document.querySelector(s)
    const head = q('[data-testid="tab-header"]')
    return {
      back: !!head.querySelector('[aria-label="Back"]'), forward: !!head.querySelector('[aria-label="Forward"]'),
      reload: !!head.querySelector('[aria-label="Reload"], [aria-label="Stop"]'),
      name: q('[data-testid="space-name"]').textContent, plus: !!q('[data-testid="header-plus"]'),
      avatar: q('[data-testid="profile-avatar"]')?.getAttribute('title'),
      backTop: q('[aria-label="Back"]').getBoundingClientRect().top,
      lefts: ['[data-testid="space-name"]', '[data-testid="header-plus"]', '[data-testid="profile-avatar"]'].map((s) => head.querySelector(s).getBoundingClientRect().left),
      nameTop: q('[data-testid="space-name"]').getBoundingClientRect().top,
    }
  })()`)
  expect(h).toMatchObject({ back: true, forward: true, reload: true, plus: true, name })
  expect(String(h.avatar)).toMatch(/^Profile: /)
  const lefts = h.lefts as number[]
  expect([...lefts].sort((a, b) => a - b)).toEqual(lefts) // reading order: name, +, avatar
  expect(h.backTop as number).toBeLessThan(h.nameTop as number) // nav row above the name row
})

test('header "+" menu offers New Tab and New Folder', async () => {
  await chrome(`document.querySelector('[data-testid="header-plus"]').click()`)
  await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')].map((b) => b.textContent)`)).toEqual(['New Tab', 'New Folder'])
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await expect.poll(() => chrome<number>(`document.querySelectorAll('.sb-menu').length`)).toBe(0)
})

test('Pinned section: locked tabs show a lock icon', async () => {
  const id = await mkTab('Locked one')
  await invoke('tab:lock', { tabId: id })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="pinned-section"] [data-testid="lock-icon"]').length`)).toBe(1)
  expect(await chrome<string>(`document.querySelector('[data-testid="pinned-section"] .sb-section-head').textContent`)).toBe('Pinned')
  await invoke('tab:unlock', { tabId: id })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="pinned-section"]').length`)).toBe(0)
})

test('Tabs section: a subpage nests under its parent; rows have ⋮, lock and Done actions', async () => {
  const p = await mkTab('Parent tab')
  const ids = { p, c: await mkTab('Child tab', `, parentId: ${JSON.stringify(p)}`) }
  await expect.poll(() => rowId('Child tab')).toBe(ids.c)
  const child = await chrome<{ parent: string; indent: boolean; acts: string[]; hiddenAtRest: boolean }>(`(() => {
    const r = document.querySelector('[data-dnd-row="${ids.c}"]')
    const acts = [...r.querySelectorAll('[data-act]')].map((b) => b.dataset.act)
    return { parent: r.dataset.parentId, indent: r.classList.contains('indent'), acts, hiddenAtRest: [...r.querySelectorAll('.sb-act-hover')].every((b) => getComputedStyle(b).display === 'none') }
  })()`)
  expect(child.parent).toBe(ids.p)
  expect(child.indent).toBe(true)
  expect(child.acts).toEqual(['more', 'lock', 'done'])
  expect(child.hiddenAtRest).toBe(true)
  // Subpages are listed right after their parent.
  const all = await rows()
  expect(all.indexOf('Child tab')).toBe(all.indexOf('Parent tab') + 1)
  expect(await chrome<string>(`document.querySelector('[data-testid="new-tab-row"]').textContent`)).toBe('New Tab')
})

test('double-click renames a tab; the name persists and "Reset to site title" clears it', async () => {
  const id = (await rowId('Parent tab'))!
  await chrome(`document.querySelector('[data-dnd-row="${id}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Page name"]')`)).toBe(true)
  await typeInto('input[aria-label="Page name"]', 'Reading list', 'Enter')
  await expect.poll(() => ev<string | undefined>(`w => w.snapshot().tabs.find((t) => t.id === ${JSON.stringify(id)}).customTitle`)).toBe('Reading list')
  await expect.poll(rows).toContain('Reading list')
  expect(await rowId('Parent tab')).toBeNull()
  // Menu entry resets it.
  await chrome(`document.querySelector('[data-dnd-row="${id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 200 }))`)
  await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')].map((b) => b.textContent)`)).toContain('Reset to site title')
  await chrome(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')].find((b) => b.textContent === 'Reset to site title').click()`)
  await expect.poll(() => ev<string | undefined>(`w => w.snapshot().tabs.find((t) => t.id === ${JSON.stringify(id)}).customTitle`)).toBeUndefined()
  await expect.poll(rows).not.toContain('Reading list')
  await invoke('tab:rename', { tabId: id, title: 'Parent tab' }) // keep a stable name for the later tests
})

test('Done strikes the title, fades the row, then archives the tab', async () => {
  const id = await mkTab('Finish me')
  await expect.poll(() => rowId('Finish me')).toBe(id)
  const archivedBefore = await chrome<number>(`window.browserAPI.invoke('archive:list', {}).then((l) => l.length)`)
  await chrome(`document.querySelector('[data-dnd-row="${id}"] [data-act="done"]').click()`)
  expect(await chrome<boolean>(`document.querySelector('[data-dnd-row="${id}"]')?.classList.contains('is-done') ?? true`)).toBe(true)
  await expect.poll(() => ev<boolean>(`w => w.snapshot().tabs.some((t) => t.id === ${JSON.stringify(id)})`), { timeout: 5000 }).toBe(false)
  expect(await chrome<number>(`window.browserAPI.invoke('archive:list', {}).then((l) => l.length)`)).toBe(archivedBefore + 1)
})

test('New Space: "+" opens the dialog (name, colour, profile with New profile…, Private); Enter creates it', async () => {
  const before = (await normal()).length
  const first = (await normal())[0]!.id
  await chrome(`document.querySelector('[data-testid="rail-add"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="New Space"]')`)).toBe(true)
  const d = await chrome<Record<string, unknown>>(`(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="New Space"]')
    return {
      name: !!dlg.querySelector('input[placeholder="Space name"]'), swatches: dlg.querySelectorAll('[role="radio"].sb-swatch').length,
      profile: [...dlg.querySelectorAll('select[aria-label="Profile"] option')].map((o) => o.textContent), priv: dlg.textContent.includes('Private'),
    }
  })()`)
  expect(d).toMatchObject({ name: true, swatches: 8, priv: true })
  expect((d.profile as string[]).at(-1)).toBe('New profile…')
  await typeInto('[role="dialog"][aria-label="New Space"] input[placeholder="Space name"]', 'Scratch', 'Enter')
  await expect.poll(async () => (await normal()).length).toBe(before + 1)
  expect((await normal()).at(-1)!.name).toBe('Scratch')
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"]').length`)).toBe(before + 1)
  await expect.poll(() => chrome<boolean>(`!document.querySelector('[role="dialog"][aria-label="New Space"]')`)).toBe(true)
  await expect.poll(() => ev<string>('w => w.snapshot().activeSpaceId')).not.toBe(first) // the new Space is active
  await invoke('space:activate', { spaceId: first })
  await expect.poll(() => rowId('Parent tab')).not.toBeNull()
})

test('rail context menu offers Edit and Delete; Edit opens the Space editor', async () => {
  const s = (await normal()).at(-1)!
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${s.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 24, clientY: 120 }))`)
  await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')].map((b) => b.textContent)`)).toEqual(['Edit Space…', 'Delete Space'])
  await chrome(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')][0].click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Edit Space"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
})

test('clicking the Space name edits the Space; sidebar:intent opens the editors', async () => {
  await chrome(`document.querySelector('[data-testid="space-name"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Edit Space"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await ev(`w => w.send(w.chrome, 'sidebar:intent', { kind: 'newSpace' })`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="New Space"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  const id = (await rowId('Parent tab'))!
  await ev(`w => w.send(w.chrome, 'sidebar:intent', { kind: 'renameTab', tabId: ${JSON.stringify(id)} })`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Page name"]')`)).toBe(true)
  await chrome(`document.querySelector('input[aria-label="Page name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
})

test('Space icon style: emoji swaps the circles for emoji and back', async () => {
  const withIcon = (await normal()).filter((s) => s.icon).length
  expect(withIcon).toBeGreaterThan(0)
  const count = (sel: string) => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"] ${sel}').length`)
  expect(await count('.sb-rail-emoji')).toBe(0)
  await invoke('settings:set', { patch: { sidebar: { spaceIconStyle: 'emoji' } } })
  await expect.poll(() => count('.sb-rail-emoji')).toBe(withIcon)
  expect(await count('.sb-rail-dot')).toBe((await normal()).length - withIcon) // Spaces without an emoji keep their circle
  await invoke('settings:set', { patch: { sidebar: { spaceIconStyle: 'circle' } } })
  await expect.poll(() => count('.sb-rail-emoji')).toBe(0)
})

test('titleDisplay "favicon-only" hides tab titles', async () => {
  expect((await rows()).length).toBeGreaterThan(0)
  await invoke('settings:set', { patch: { sidebar: { titleDisplay: 'favicon-only' } } })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="tab-row"] .sb-title').length`)).toBe(0)
  expect(await chrome<number>(`document.querySelectorAll('[data-testid="tab-row"] .sb-favicon').length`)).toBeGreaterThan(0)
  await invoke('settings:set', { patch: { sidebar: { titleDisplay: 'truncate' } } })
  await expect.poll(async () => (await rows()).length).toBeGreaterThan(0)
})

test('showSpaceNames off leaves a colour dot in the header instead of the name', async () => {
  await invoke('settings:set', { patch: { sidebar: { showSpaceNames: false } } })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="space-name"] .sb-name-text').length`)).toBe(0)
  expect(await chrome<number>(`document.querySelectorAll('[data-testid="space-name"] .sb-name-dot').length`)).toBe(1)
  await invoke('settings:set', { patch: { sidebar: { showSpaceNames: true } } })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="space-name"] .sb-name-text').length`)).toBe(1)
})

test('no modifier-less key handlers: Delete / Backspace / letters on a focused row do nothing', async () => {
  const id = (await rowId('Parent tab'))!
  const before = await ev<number>('w => w.snapshot().tabs.length')
  await chrome(`(() => { const r = document.querySelector('[data-dnd-row="${id}"]'); r.focus(); for (const key of ['Delete', 'Backspace', 'F2', 'r', 'd', 'x']) r.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return 1 })()`)
  expect(await chrome<boolean>(`!document.querySelector('input[aria-label="Page name"]')`)).toBe(true)
  expect(await ev<number>('w => w.snapshot().tabs.length')).toBe(before)
})

test('Settings: the password manager is a picker of installed extensions plus None', async () => {
  const inSettings = await openSettings(app, 'Extensions')
  const opts = await inSettings<string[]>(`(async () => {
    for (let i = 0; i < 40 && !document.querySelector('select[aria-label="Password manager"]'); i++) await new Promise((r) => setTimeout(r, 100))
    const s = document.querySelector('select[aria-label="Password manager"]')
    return s ? [...s.options].map((o) => o.textContent) : []
  })()`)
  expect(opts[0]).toBe('None')
})

// ── waiting for the main-side work ───────────────────────────────────────────────────────────────

test.fixme('folder rows: open / closed, "Mail (3 tabs)", tabs inside — needs folder:create / tab:move folderId', async () => {
  const f = await chrome<{ folderId: string }>(`window.browserAPI.invoke('folder:create', { name: 'Mail' })`)
  const ids = await ev<string[]>(`(w, core) => [1, 2, 3].map((n) => core.model.createTab({ url: ${JSON.stringify(page('mail'))} + n, activate: false }).id)`)
  for (const [i, tabId] of ids.entries()) await invoke('tab:move', { tabId, folderId: f.folderId, index: i })
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="folder-title"]').textContent`)).toBe('Mail (3 tabs)')
  await invoke('folder:setCollapsed', { folderId: f.folderId, collapsed: true })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-folder-id="${f.folderId}"]').length`)).toBe(0)
  expect(await chrome<string>(`document.querySelector('[data-testid="folder-title"]').textContent`)).toBe('Mail (3 tabs)')
})

test.fixme('double-click renames a folder; New Folder from the "+" menu starts an inline rename — needs folder:create / folder:rename', async () => {
  await chrome(`document.querySelector('[data-testid="header-plus"]').click()`)
  await chrome(`[...document.querySelectorAll('.sb-menu [role="menuitem"]')].find((b) => b.textContent === 'New Folder').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Folder name"]')`)).toBe(true)
  await typeInto('input[aria-label="Folder name"]', 'Reading', 'Enter')
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="folder-title"]').textContent`)).toContain('Reading')
})

test.fixme('deleting a Space shows an Undo toast that restores it — needs the spaceDeleted toast and space:restore', async () => {
  const s = (await normal()).at(-1)!
  await invoke('space:delete', { spaceId: s.id })
  await expect.poll(() => ev<string[]>('(w, core) => core.toasts.map((t) => t.kind)')).toContain('spaceDeleted')
  await invoke('space:restore', { spaceId: s.id })
  expect((await normal()).some((x) => x.id === s.id)).toBe(true)
})

test.fixme("header shows this Space's pinned extension icons — needs extensions:pinToSpace / ExtensionInfo.pinnedSpaceIds", async () => {
  expect(await chrome<number>(`document.querySelectorAll('[data-testid="tab-header"] [data-testid="ext-pinned"]').length`)).toBeGreaterThan(0)
})

test.fixme('Quick Search rail button toggles the temporary Space — needs space:toggleQuick', async () => {
  await chrome(`document.querySelector('[data-testid="rail-quick"]').click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).kind')).toBe('quick')
})
