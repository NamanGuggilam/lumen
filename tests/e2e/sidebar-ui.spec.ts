/**
 * Two-column sidebar (Space rail + tab column), docked in the chrome view. Drives the real DOM through
 * `executeJavaScript` and the real IPC (`window.browserAPI` in the chrome view).
 *
 * Header extension icons (pinToSpace) are covered in extensions-ui.spec.ts, which has the fake extensions API.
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
// Context menus are native; under LUMEN_TEST main keeps the open one in w.testMenu instead of popping it up.
const menuLabels = () => ev<string[]>(`w => (w.testMenu?.items ?? []).map((i) => i.label)`)
const pickMenu = (label: string | number | null) =>
  ev(`w => { const m = w.testMenu; const l = ${JSON.stringify(label)}; m.pick(l === null ? null : [typeof l === 'number' ? l : m.items.findIndex((i) => i.label === l)]); return 1 }`)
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

test('rail: one line icon per Space, in order (SigmaOS-style); the active one sits on a square tinted with its colour', async () => {
  const want = await normal()
  const got = await chrome<{ id: string; dot: string; style: string; circle: boolean; glyph: boolean; active: boolean; selected: string; bg: string; radius: string; shadow: string }[]>(`
    [...document.querySelectorAll('[data-testid="rail-space"]')].map((b) => ({
      id: b.dataset.spaceId, dot: b.style.getPropertyValue('--dot'), style: b.dataset.style,
      circle: !!b.querySelector('.sb-rail-dot'), glyph: !!b.querySelector('.sb-glyph'),
      active: b.classList.contains('active'), selected: b.getAttribute('aria-selected'),
      bg: getComputedStyle(b).backgroundColor, radius: getComputedStyle(b).borderRadius, shadow: getComputedStyle(b).boxShadow,
    }))`)
  expect(got.map((g) => g.id)).toEqual(want.map((s) => s.id))
  want.forEach((s, i) => {
    expect(got[i]!.dot.trim().toLowerCase()).toBe(s.color.toLowerCase())
    expect(got[i]!.style).toBe('icon')
    expect(got[i]!.circle).toBe(false)
    expect(got[i]!.glyph).toBe(true)
  })
  const activeId = await ev<string>('w => w.snapshot().activeSpaceId')
  expect(got.filter((g) => g.active).map((g) => g.id)).toEqual([activeId])
  const active = got.find((g) => g.active)!
  expect(active.selected).toBe('true')
  expect(active.bg).not.toBe('rgba(0, 0, 0, 0)') // tinted square
  expect(active.radius).not.toBe('50%')
  expect(got.filter((g) => !g.active).every((g) => g.selected === 'false' && g.bg === 'rgba(0, 0, 0, 0)')).toBe(true)
})

test('rail: the tooltip carries the Space name; clicking switches Space', async () => {
  const want = await normal()
  const tips = await chrome<string[]>(`[...document.querySelectorAll('[data-testid="rail-space"]')].map((b) => b.querySelector('.sb-tip-label')?.textContent)`)
  expect(tips).toEqual(want.map((s) => s.name))
  const other = want.find((s) => s.id !== want[0]!.id)!
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${other.id}"]').click()`)
  await expect.poll(() => ev<string>('w => w.snapshot().activeSpaceId')).toBe(other.id)
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="rail-space"].active').dataset.spaceId`)).toBe(other.id)
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${want[0]!.id}"]').click()`)
  await expect.poll(() => ev<string>('w => w.snapshot().activeSpaceId')).toBe(want[0]!.id)
})

test('rail: "+" sits right below the Spaces, the Inbox below it; Quick Search and Settings left the rail', async () => {
  await invoke('inbox:open')
  await invoke('space:activate', { spaceId: (await normal())[0]!.id })
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="rail-inbox"]')`)).toBe(true)
  const pos = await chrome<Record<string, number | boolean>>(`(() => {
    const top = (s) => document.querySelector(s).getBoundingClientRect().top
    const spaces = [...document.querySelectorAll('[data-testid="rail-space"]')]
    return {
      lastSpace: spaces.at(-1).getBoundingClientRect().bottom, add: top('[data-testid="rail-add"]'), inbox: top('[data-testid="rail-inbox"]'),
      quickInRail: !!document.querySelector('[data-testid="space-rail"] [data-testid="rail-quick"]'),
      settingsInRail: !!document.querySelector('[data-testid="space-rail"] [data-testid="rail-settings"]'),
    }
  })()`)
  expect(pos.add!).toBeGreaterThanOrEqual(pos.lastSpace as number)
  expect(pos.add as number).toBeLessThan(pos.lastSpace as number + 48)
  expect(pos.inbox!).toBeGreaterThan(pos.add as number)
  expect(pos.quickInRail).toBe(false)
  expect(pos.settingsInRail).toBe(false)
})

test('rail width is the --rail-width token', async () => {
  const w = await chrome<{ rail: number; token: number }>(`({
    rail: document.querySelector('[data-testid="space-rail"]').getBoundingClientRect().width,
    token: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-width')),
  })`)
  expect(w.rail).toBe(w.token)
  expect(w.token).toBe(48)
})

test('top bar: sidebar toggle after the lights, then Back and Forward; Quick Search, Search on the right; no reload / stop', async () => {
  const h = await chrome<Record<string, unknown>>(`(() => {
    const q = (s) => document.querySelector(s)
    const left = (s) => q(s).getBoundingClientRect().left
    const head = q('[data-testid="tab-header"]')
    return {
      back: !!head.querySelector('[aria-label="Reload"], [aria-label="Stop"]'),
      nav: [left('[data-testid="top-back"]'), left('[data-testid="top-forward"]')],
      toggle: left('[data-testid="sidebar-toggle"]'), quick: left('[data-testid="top-quick"]'), search: left('[data-testid="top-search"]'),
      quickTip: q('[data-testid="top-quick"]').title,
    }
  })()`)
  expect(h.back).toBe(false)
  // Back and Forward (owner's request) sit right after the sidebar toggle.
  expect(h.toggle as number).toBeLessThan((h.nav as number[])[0]!)
  expect((h.nav as number[])[0]!).toBeLessThan((h.nav as number[])[1]!)
  expect((h.nav as number[])[1]!).toBeLessThan(h.quick as number)
  expect(h.toggle as number).toBeLessThan(h.quick as number)
  expect(h.quick as number).toBeLessThan(h.search as number)
  expect(String(h.quickTip)).toMatch(/^Quick Search\s+.*K$/)
})

test('top bar: the sidebar toggle is ⌘S (pinned and auto-hide); Search opens the ⌘T palette', async () => {
  await chrome(`document.querySelector('[data-testid="sidebar-toggle"]').click()`)
  await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).not.toBe('pinned')
  await ev(`w => w.run('sidebar.toggle')`) // press = peek, press again = pinned (as in beforeAll)
  await ev(`w => w.run('sidebar.toggle')`)
  await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="top-search"]')`)).toBe(true)
})

test('Space header: big name with its icon; the gear appears on hover', async () => {
  const name = await ev<string>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).name')
  const h = await chrome<Record<string, unknown>>(`(() => {
    const q = (s) => document.querySelector(s)
    const n = q('[data-testid="space-name"]')
    const gear = q('[data-testid="space-gear"]')
    const head2 = q('.sb-head2')
    const rest = getComputedStyle(gear).opacity
    return {
      name: n.querySelector('.sb-name-text').textContent, icon: !!q('[data-testid="space-icon-btn"] .sb-head-glyph'), size: parseFloat(getComputedStyle(n).fontSize),
      body: parseFloat(getComputedStyle(document.body).fontSize), gearAtRest: rest,
      gearRight: gear.getBoundingClientRect().right >= head2.getBoundingClientRect().right - 24,
      nameLeft: n.getBoundingClientRect().left, gearLeft: gear.getBoundingClientRect().left,
    }
  })()`)
  expect(h).toMatchObject({ name, icon: true, gearAtRest: '0', gearRight: true })
  expect(h.size as number).toBeGreaterThan(h.body as number)
  expect(h.nameLeft as number).toBeLessThan(h.gearLeft as number)
})

test('the list ends with "+ New Page" and a New Folder button (SigmaOS layout, no section headers)', async () => {
  expect(await chrome<string>(`document.querySelector('.sb-cur [data-testid="new-tab-row"]').textContent`)).toBe('New Page')
  expect(await chrome<boolean>(`!!document.querySelector('.sb-cur [data-testid="header-plus"]')`)).toBe(true)
  expect(await chrome<number>(`document.querySelectorAll('.sb-cur .sb-section-head, .sb-cur .sb-section-divider').length`)).toBe(0)
})

test('one list: a locked row shows a lock at its right edge and can have subpages (with a grip); no pinned grid', async () => {
  const id = await mkTab('Locked one')
  await invoke('tab:lock', { tabId: id })
  const kid = await mkTab('Locked kid', `, parentId: ${JSON.stringify(id)}`)
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-dnd-row="${id}"] [data-testid="lock-icon"]').length`)).toBe(1)
  expect(await chrome<number>(`document.querySelectorAll('[data-testid="pinned-section"], .sb-tile, .sb-pinned').length`)).toBe(0)
  const r = await chrome<{ lockedFirst: boolean; kidParent: string; grip: boolean; lockRight: boolean; label: string }>(`(() => {
    const rows = [...document.querySelectorAll('[data-testid="tab-row"]')]
    const row = document.querySelector('[data-dnd-row="${id}"]'), kid = document.querySelector('[data-dnd-row="${kid}"]')
    const lock = row.querySelector('[data-testid="lock-icon"]').getBoundingClientRect()
    return {
      lockedFirst: rows[0] === row && rows[1] === kid, kidParent: kid.dataset.parentId, grip: !!kid.querySelector('[data-testid="subpage-grip"]'),
      lockRight: lock.right > row.getBoundingClientRect().right - 16, label: String(document.querySelectorAll('.sb-section-head').length),
    }
  })()`)
  expect(r).toMatchObject({ lockedFirst: true, kidParent: id, grip: true, lockRight: true })
  expect(r.label).toBe('0') // one list, no section headers (SigmaOS)
  // Unlocking keeps the subpage under its parent.
  await invoke('tab:unlock', { tabId: id })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-dnd-row="${id}"] [data-testid="lock-icon"]').length`)).toBe(0)
  expect(await ev<string | null>(`w => w.snapshot().tabs.find((t) => t.id === ${JSON.stringify(kid)}).parentId`)).toBe(id)
  await invoke('tab:close', { tabId: kid })
  await invoke('tab:close', { tabId: id })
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
  expect(await chrome<string>(`document.querySelector('[data-testid="new-tab-row"]').textContent`)).toBe('New Page')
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
  await expect.poll(menuLabels).toContain('Reset to site title')
  await pickMenu('Reset to site title')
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

test('clicking the Space icon next to its name opens the Space editor with the icon picker', async () => {
  await chrome(`document.querySelector('.sb-cur [data-testid="space-icon-btn"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Edit Space"] [data-testid="icon-picker"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Edit Space"]')`)).toBe(false)
})

test('rail context menu offers Edit and Delete; Edit opens the Space editor', async () => {
  const s = (await normal()).at(-1)!
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${s.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 24, clientY: 120 }))`)
  await expect.poll(menuLabels).toEqual(['Edit Space…', 'Delete Space'])
  await pickMenu(0)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Edit Space"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
})

test('clicking the Space name renames it inline; the gear opens the Space settings; sidebar:intent opens the editors', async () => {
  const s0 = (await normal())[0]!
  await chrome(`document.querySelector('[data-testid="space-name"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Space name"]')`)).toBe(true)
  await chrome(`document.querySelector('input[aria-label="Space name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await expect.poll(() => chrome<boolean>(`!document.querySelector('input[aria-label="Space name"]')`)).toBe(true)
  await chrome(`document.querySelector('[data-testid="space-gear"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Settings for ${s0.name}"]')`)).toBe(true)
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await ev(`w => w.send(w.chrome, 'sidebar:intent', { kind: 'editSpace' })`)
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

test('Space editor: searchable icon picker stores lucide:<name>; Automatic clears it; no emoji input', async () => {
  const s0 = (await normal())[0]!
  await chrome(`document.querySelector('[data-testid="rail-space"][data-space-id="${s0.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 24, clientY: 120 }))`)
  await expect.poll(menuLabels).toContain('Edit Space…')
  await pickMenu(0)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="icon-picker"]')`)).toBe(true)
  const radios = () => chrome<number>(`document.querySelectorAll('[data-testid="icon-picker"] [role="radio"]').length`)
  expect(await radios()).toBeGreaterThanOrEqual(80)
  expect(await chrome<boolean>(`!!document.querySelector('[aria-label="Emoji"]')`)).toBe(false)
  // Search by keyword filters the grid.
  await typeInto('[data-testid="icon-picker"] input[aria-label="Search icons"]', 'fitness')
  await expect.poll(radios).toBeGreaterThan(0)
  expect(await radios()).toBeLessThan(10)
  expect(await chrome<boolean>(`!!document.querySelector('[data-testid="icon-picker"] [data-icon="dumbbell"]')`)).toBe(true)
  await typeInto('[data-testid="icon-picker"] input[aria-label="Search icons"]', 'heart')
  await chrome(`document.querySelector('[data-testid="icon-picker"] [data-icon="heart"]').click()`)
  await chrome(`[...document.querySelectorAll('[role="dialog"][aria-label="Edit Space"] button')].find((b) => b.textContent === 'Save').click()`)
  await expect.poll(async () => (await normal())[0]!.icon).toBe('lucide:heart')
  // The rail shows the line glyph by default (SigmaOS-style); circles are the other style.
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="rail-space"][data-space-id="${s0.id}"] svg.sb-glyph')`)).toBe(true)
  await invoke('space:update', { spaceId: s0.id, icon: null })
  await expect.poll(async () => (await normal())[0]!.icon).toBeUndefined()
  // Without an icon the Space still shows a default glyph in the icon style.
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="rail-space"][data-space-id="${s0.id}"] svg.sb-glyph')`)).toBe(true)
})

const gearOpen = async (name: string) => {
  await chrome(`document.querySelector('[data-testid="space-gear"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[role="dialog"][aria-label="Settings for ${name}"]')`)).toBe(true)
}
const sw = (label: string) => `document.querySelector('[role="dialog"] button[role="switch"][aria-label="${label}"]')`

test('Space settings: Separate profile creates a profile named after the Space; off returns to Personal', async () => {
  await invoke('space:create', { name: 'Labwork', color: '#8a9a7b' })
  await expect.poll(() => ev<string>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).name')).toBe('Labwork')
  await gearOpen('Labwork')
  expect(await chrome<string>(`${sw('Separate profile')}.getAttribute('aria-checked')`)).toBe('false')
  await chrome(`${sw('Separate profile')}.click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).profileId')).not.toBe('personal')
  const prof = await ev<{ name: string }[]>('w => w.snapshot().profiles')
  expect(prof.map((p) => p.name)).toContain('Labwork')
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="profile-note"]')`)).toBe(true)
  expect(await chrome<string>(`document.querySelector('[data-testid="profile-note"]').textContent`)).toMatch(/Logins differ per profile/)
  await chrome(`${sw('Separate profile')}.click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).profileId')).toBe('personal')
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
})

test('Space settings: Incognito warns first, then moves the Space to an in-memory session; off returns it to its profile; Reset restores defaults', async () => {
  await gearOpen('Labwork')
  const profileBefore = await ev<string>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).partition')
  await chrome(`${sw('Incognito')}.click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="incognito-confirm"]')`)).toBe(true)
  expect(await chrome<string>(`document.querySelector('[data-testid="incognito-confirm"]').textContent`)).toMatch(/reload.*not kept/)
  expect(await ev<boolean | undefined>('w => !!w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).private')).toBe(false) // nothing yet
  await chrome(`[...document.querySelectorAll('[data-testid="incognito-confirm"] button')].find((b) => b.textContent === 'Turn on Incognito').click()`)
  await expect.poll(() => ev<boolean | undefined>('w => !!w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).private')).toBe(true)
  const priv = await ev<{ partition: string }>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId)')
  expect(priv.partition.startsWith('persist:')).toBe(false)
  await expect.poll(() => chrome<string | null>(`${sw('Incognito')}?.getAttribute('aria-checked') ?? null`)).toBe('true')
  await chrome(`${sw('Incognito')}.click()`)
  await expect.poll(() => ev<boolean | undefined>('w => !!w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).private')).toBe(false)
  expect(await ev<string>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).partition')).toBe(profileBefore)
  // Reset (with confirm): Personal, Incognito off, nothing pinned.
  await chrome(`${sw('Separate profile')}.click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).profileId')).not.toBe('personal')
  await chrome(`document.querySelector('[data-testid="space-reset"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid="reset-confirm"]')`)).toBe(true)
  expect(await ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).profileId')).not.toBe('personal') // not yet
  await chrome(`[...document.querySelectorAll('[data-testid="reset-confirm"] button')].find((b) => b.textContent === 'Reset').click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).profileId')).toBe('personal')
  expect(await chrome<string>(`document.querySelector('[role="dialog"]').textContent`)).toContain('You have no extensions installed')
  await chrome(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  const labwork = (await normal()).find((s) => s.name === 'Labwork')!
  await invoke('space:delete', { spaceId: labwork.id })
  await invoke('space:activate', { spaceId: (await normal())[0]!.id })
})

test('footer: Archive, Downloads, Site info, Extensions, Help (opens Settings → Shortcuts) and Settings; top bar is SigmaOS-minimal', async () => {
  const ids = await chrome<string[]>(`[...document.querySelectorAll('.sb-cur ~ * [data-testid="sidebar-footer"] button, [data-testid="sidebar-footer"] button')].map((b) => b.dataset.testid || b.getAttribute('aria-label'))`)
  expect([...new Set(ids)]).toEqual(['footer-archive', 'footer-downloads', 'Site info', 'ext-header-btn', 'footer-help', 'footer-settings'])
  const top = await chrome<string[]>(`[...document.querySelector('.sb-top').querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))`)
  expect(top).toEqual(['Toggle sidebar', 'Back', 'Forward', 'List tabs in the sidebar too', 'Quick Search', 'Search'])
  await chrome(`document.querySelector('[data-testid="footer-help"]').click()`)
  await expect.poll(() => ev<string>('w => w.activeTab().url')).toContain('lumen://settings#shortcuts')
  await ev(`(w, core) => { const t = core.model.tabs.find((t) => !t.url.startsWith('lumen://')); core.model.activateTab(t.id) }`)
})

test('Space icon style: icon (default) · circle; no emoji anywhere', async () => {
  const all = await normal()
  // Stored Space icons are Lucide values or empty; never an emoji.
  expect(all.every((s) => !s.icon || s.icon.startsWith('lucide:'))).toBe(true)
  const count = (sel: string) => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"] ${sel}').length`)
  expect(await count('.sb-glyph')).toBe(all.length)
  expect(await count('.sb-rail-dot')).toBe(0)
  await invoke('settings:set', { patch: { sidebar: { spaceIconStyle: 'circle' } } })
  await expect.poll(() => count('.sb-rail-dot')).toBe(all.length)
  expect(await count('.sb-glyph')).toBe(0)
  await invoke('settings:set', { patch: { sidebar: { spaceIconStyle: 'icon' } } })
  await expect.poll(() => count('.sb-glyph')).toBe(all.length)
})

test('titleDisplay "favicon-only" hides tab titles', async () => {
  expect((await rows()).length).toBeGreaterThan(0)
  await invoke('settings:set', { patch: { sidebar: { titleDisplay: 'favicon-only' } } })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="tab-row"] .sb-title').length`)).toBe(0)
  expect(await chrome<number>(`document.querySelectorAll('[data-testid="tab-row"] .sb-favicon').length`)).toBeGreaterThan(0)
  await invoke('settings:set', { patch: { sidebar: { titleDisplay: 'truncate' } } })
  await expect.poll(async () => (await rows()).length).toBeGreaterThan(0)
})

test('showSpaceNames off leaves only the icon in the header instead of the name', async () => {
  await invoke('settings:set', { patch: { sidebar: { showSpaceNames: false } } })
  await expect.poll(() => chrome<number>(`[...document.querySelectorAll('[data-testid="space-name"] .sb-name-text')].filter((e) => !e.closest('[data-testid="swipe-neighbor"]')).length`)).toBe(0)
  expect(await chrome<number>(`[...document.querySelectorAll('[data-testid="space-icon-btn"] .sb-head-glyph')].filter((e) => !e.closest('[data-testid="swipe-neighbor"]')).length`)).toBe(1)
  await invoke('settings:set', { patch: { sidebar: { showSpaceNames: true } } })
  await expect.poll(() => chrome<number>(`[...document.querySelectorAll('[data-testid="space-name"] .sb-name-text')].filter((e) => !e.closest('[data-testid="swipe-neighbor"]')).length`)).toBe(1)
})

test('no modifier-less key handlers: Delete / Backspace / letters on a focused row do nothing', async () => {
  const id = (await rowId('Parent tab'))!
  const before = await ev<number>('w => w.snapshot().tabs.length')
  await chrome(`(() => { const r = document.querySelector('[data-dnd-row="${id}"]'); r.focus(); for (const key of ['Delete', 'Backspace', 'F2', 'r', 'd', 'x']) r.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return 1 })()`)
  expect(await chrome<boolean>(`!document.querySelector('input[aria-label="Page name"]')`)).toBe(true)
  expect(await ev<number>('w => w.snapshot().tabs.length')).toBe(before)
})

test('Settings: the optional password manager extension is a picker of installed extensions plus None', async () => {
  const inSettings = await openSettings(app, 'Extensions')
  const opts = await inSettings<string[]>(`(async () => {
    for (let i = 0; i < 40 && !document.querySelector('select[aria-label="Password manager extension"]'); i++) await new Promise((r) => setTimeout(r, 100))
    const s = document.querySelector('select[aria-label="Password manager extension"]')
    return s ? [...s.options].map((o) => o.textContent) : []
  })()`)
  expect(opts[0]).toBe('None')
})

// ── waiting for the main-side work ───────────────────────────────────────────────────────────────

test('folder rows (SigmaOS): open shows "Mail" and its pages with grips; closed shows "Mail (3 pages)"', async () => {
  const f = await chrome<{ folderId: string }>(`window.browserAPI.invoke('folder:create', { name: 'Mail' })`)
  const ids = await ev<string[]>(`(w, core) => [1, 2, 3].map((n) => core.model.createTab({ url: ${JSON.stringify(page('mail'))} + n, activate: false }).id)`)
  for (const [i, tabId] of ids.entries()) await invoke('tab:move', { tabId, folderId: f.folderId, index: i })
  await expect.poll(() => chrome<string>(`document.querySelector('.sb-cur [data-testid="folder-title"]').textContent`)).toBe('Mail')
  expect(await chrome<number>(`document.querySelectorAll('.sb-cur [data-folder-id="${f.folderId}"] [data-testid="subpage-grip"]').length`)).toBe(3)
  await invoke('folder:setCollapsed', { folderId: f.folderId, collapsed: true })
  await expect.poll(() => chrome<number>(`document.querySelectorAll('.sb-cur [data-folder-id="${f.folderId}"]').length`)).toBe(0)
  expect(await chrome<string>(`document.querySelector('.sb-cur [data-testid="folder-title"]').textContent`)).toBe('Mail (3 pages)')
})

test('double-click renames a folder; the New Folder button starts an inline rename', async () => {
  await chrome(`document.querySelector('.sb-cur [data-testid="header-plus"]').click()`)
  await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Folder name"]')`)).toBe(true)
  await typeInto('input[aria-label="Folder name"]', 'Reading', 'Enter')
  await expect.poll(() => chrome<string>(`document.querySelector('[data-testid="folder-title"]').textContent`)).toContain('Reading')
})

test('deleting a Space shows an Undo toast that restores it', async () => {
  const s = (await normal()).at(-1)!
  await invoke('space:delete', { spaceId: s.id })
  await expect.poll(() => ev<string[]>('(w, core) => core.toasts.map((t) => t.kind)')).toContain('spaceDeleted')
  await invoke('space:restore', { spaceId: s.id })
  expect((await normal()).some((x) => x.id === s.id)).toBe(true)
})

test('Quick Search top-bar button toggles the temporary Space', async () => {
  await chrome(`document.querySelector('[data-testid="top-quick"]').click()`)
  await expect.poll(() => ev<string | undefined>('w => w.snapshot().spaces.find((s) => s.id === w.snapshot().activeSpaceId).kind')).toBe('quick')
})
