import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const page = (title: string) => `data:text/html,${encodeURIComponent(`<title>${title}</title><body>${title}</body>`)}`

/** Tests in this file share one profile and run in order: they relaunch the app against it. */
test.describe.configure({ mode: 'serial' })

const userData = mkdtempSync(join(tmpdir(), 'lumen-p2-'))
let app: ElectronApplication

async function launch(): Promise<void> {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: userData, LUMEN_START_URL: page('Home') },
  })
  await expect.poll(() => ev<boolean>('w => !!w'), { timeout: 20_000 }).toBe(true)
}

async function quit(): Promise<void> {
  await app.evaluate(({ app }) => app.quit())
  await app.waitForEvent('close').catch(() => {})
}

const ev = <T>(fn: string, arg?: unknown) =>
  app.evaluate(
    (_e, [src, a]) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', 'arg', `return (${src})(w, core, arg)`)(L?.focused(), L?.core, a)
    },
    [fn, arg] as const,
  ) as Promise<T>

const snap = () => ev<any>('w => w.snapshot()')
const activeTitle = () => ev<string>('w => w.activeTab()?.title ?? ""')

test.afterAll(async () => {
  await app?.close().catch(() => {})
})

test('first run seeds Physics, Apps, School with a home tab', async () => {
  await launch()
  const s = await snap()
  const normal = s.spaces.filter((x: any) => x.kind !== 'inbox')
  expect(normal.map((x: any) => x.name)).toEqual(['Physics', 'Apps', 'School'])
  expect(s.spaces.filter((x: any) => x.kind === 'inbox').map((x: any) => x.name)).toEqual(['Inbox']) // built-in, listed last
  // Profiles (Phase 7): every Space starts on the one Personal profile (one shared session).
  expect(new Set(s.spaces.map((x: any) => x.partition)).size).toBe(1)
  expect(new Set(s.spaces.map((x: any) => x.profileId))).toEqual(new Set(['personal']))
  expect(s.activeSpaceId).toBe(s.spaces[0].id)
  await expect.poll(activeTitle, { timeout: 15_000 }).toBe('Home')
})

test('new tabs, ⌘1–9 Space switching, and an empty Space shows no page view', async () => {
  await ev(`(w, core, url) => core.model.createTab({ url })`, page('Second'))
  await expect.poll(activeTitle).toBe('Second')
  const s1 = await snap()
  expect(s1.tabs.filter((t: any) => t.spaceId === s1.activeSpaceId)).toHaveLength(2)

  await ev('w => w.run("space.2")')
  const s = await snap()
  expect(s.activeSpaceId).toBe(s.spaces[1].id)
  expect(s.activeTabId).toBeNull()
  expect(await ev<number>('w => w.paneLayout().length')).toBe(0) // no page view shown

  await ev('w => w.run("space.1")')
  await expect.poll(activeTitle).toBe('Second') // remembers the Space's last active tab
})

test('Profiles have separate cookie jars (Spaces on one profile share theirs)', async () => {
  const other = await ev<string>('(w, core) => core.profiles.create({ name: "Other" }).partition')
  const parts = [(await snap()).spaces[0].partition, other]
  const result = await app.evaluate(async ({ session }, [a, b]) => {
    await session.fromPartition(a!).cookies.set({ url: 'https://example.com', name: 'who', value: 'physics' })
    const inA = await session.fromPartition(a!).cookies.get({ url: 'https://example.com' })
    const inB = await session.fromPartition(b!).cookies.get({ url: 'https://example.com' })
    return { a: inA.length, b: inB.length }
  }, parts)
  expect(result).toEqual({ a: 1, b: 0 })
})

test('Locked tabs, subpages, Done/⌘W with ⌘⇧T, and moving a tab to another Space', async () => {
  const s = await snap()
  const [home, second] = s.tabs.filter((t: any) => t.spaceId === s.activeSpaceId).sort((a: any, b: any) => a.createdAt - b.createdAt)
  const tab = async (id: string) => (await snap()).tabs.find((x: any) => x.id === id)

  // Locked (= the old pinned): remembers its home URL and refuses ⌘W with a "Locked · Unlock" toast.
  await ev(`(w, core, id) => core.model.lockTab(id)`, home.id)
  expect(await tab(home.id)).toMatchObject({ pinned: true, pinnedUrl: (await tab(home.id)).url })
  await ev(`(w, core, id) => { core.model.activateTab(id); w.run('tab.close') }`, home.id)
  expect(await tab(home.id)).toBeTruthy()
  expect((await snap()).toasts.some((t: any) => t.kind === 'locked' && t.tabId === home.id)).toBe(true)
  await ev(`(w, core) => core.toasts.splice(0)`)

  // Subpages: a child under "Second", collapsible; renaming shows a custom title.
  const childId = await ev<string>(`(w, core, a) => core.model.createTab({ url: a.url, parentId: a.parent, activate: false }).id`, {
    url: page('Child'),
    parent: second.id,
  })
  expect((await tab(childId)).parentId).toBe(second.id)
  await ev(`(w, core, id) => { core.model.setCollapsed(id, true); core.model.renameTab(id, 'My group') }`, second.id)
  expect(await tab(second.id)).toMatchObject({ collapsed: true, customTitle: 'My group' })

  // ⌘W on a normal tab = Done → Archive; ⌘⇧T brings it back.
  await ev(`(w, core, id) => { core.model.activateTab(id); w.run('tab.close') }`, childId)
  expect(await tab(childId)).toBeUndefined()
  expect((await ev<any[]>(`(w, core) => core.listArchive()`)).some((a) => a.id === childId)).toBe(true)
  await ev(`w => w.run('tab.reopen')`)
  expect(await tab(childId)).toBeTruthy()

  // Move "Second" to Apps (on another profile, so a different cookie jar): its subpage is promoted and its view reloads there.
  // (Moving between Spaces on the same profile keeps the live tab: see profiles.spec.ts.)
  const apps = s.spaces.find((x: any) => x.name === 'Apps').id
  const otherPartition = await ev<string>(`(w, core, id) => { const p = core.profiles.list().find((x) => x.name === 'Other'); core.model.setSpaceProfile(id, p.id); return p.partition }`, apps)
  await ev(`(w, core, a) => core.model.moveToSpace(a.id, a.apps)`, { id: second.id, apps })
  expect(await tab(second.id)).toMatchObject({ spaceId: apps, parentId: null, live: false })
  expect((await tab(childId)).parentId).toBeNull()
  await ev(`(w, core, id) => core.model.activateTab(id)`, second.id)
  expect(await ev<string>(`(w, core, id) => w.livePartition.get(id)`, second.id)).toBe(otherPartition)
  await expect.poll(activeTitle).toBe('Second')
})

test('restart restores Spaces, tabs, back/forward stack — loading only the active tab', async () => {
  // Build a back stack in the active tab, plus a background tab in the same Space.
  await ev(`(w, core, url) => w.navigate(url)`, page('Third'))
  await expect.poll(activeTitle).toBe('Third')
  const bgId = await ev<string>(`(w, core, url) => core.model.createTab({ url, activate: false }).id`, page('Background'))
  const before = await snap()
  await quit()

  await launch()
  const after = await snap()
  expect(after.spaces.map((x: any) => x.name)).toEqual(before.spaces.map((x: any) => x.name))
  expect(after.tabs.map((t: any) => t.id).sort()).toEqual(before.tabs.map((t: any) => t.id).sort())
  expect(after.activeSpaceId).toBe(before.activeSpaceId)
  expect(after.activeTabId).toBe(before.activeTabId)
  await expect.poll(activeTitle, { timeout: 15_000 }).toBe('Third')
  await expect.poll(async () => (await snap()).tabs.find((t: any) => t.id === after.activeTabId).canGoBack).toBe(true)

  // Lazy restore: exactly one live view.
  expect(await ev<string[]>('w => w.views.liveIds()')).toEqual([after.activeTabId])
  expect((await snap()).tabs.find((t: any) => t.id === bgId).live).toBe(false)
})

test('auto-archive: a tab unfocused for 13h is archived on next launch, with a toast + Restore', async () => {
  const s = await snap()
  const bg = s.tabs.find((t: any) => t.title === 'Background' || t.url.includes('Background'))
  const thirteenHoursAgo = Date.now() - 13 * 3600e3
  await ev(`(w, core, a) => { core.model.applyLastFocused([{ id: a.id, lastFocusedAt: a.at }]); core.flush() }`, { id: bg.id, at: thirteenHoursAgo })
  await quit()

  await launch()
  let after = await snap()
  expect(after.tabs.find((t: any) => t.id === bg.id)).toBeUndefined()
  expect(after.toasts).toHaveLength(1)
  expect(after.toasts[0].text).toBe('1 tab archived')
  expect(after.toasts[0].archivedIds).toEqual([bg.id])
  // pinned tab ("Home") is older than nothing but must survive regardless
  expect(after.tabs.some((t: any) => t.pinned)).toBe(true)

  await ev(`(w, core, ids) => core.restoreArchived(ids)`, after.toasts[0].archivedIds)
  after = await snap()
  expect(after.tabs.find((t: any) => t.id === bg.id)?.spaceId).toBe(bg.spaceId)
  expect(after.toasts).toHaveLength(0)
})

test('auto-hide sidebar: the floating panel covers only its strip, and a hold blocks hiding', async () => {
  // Edge reveal only acts in the focused window.
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  const view = () => ev<any>('w => w.edges.view(w.tabsSide)')
  await ev('w => { w.testCursor = { x: 900, y: 400 } }') // pointer over the page, away from the panel
  await ev('w => w.edges.setMode(w.tabsSide, "auto")')
  await ev('w => w.edges.toggle(w.tabsSide)') // keyboard peek
  expect(await view()).toMatchObject({ visible: true, floating: true })
  const width = (await view()).width
  // The floating card is inset with room for its shadow; the overlay covers just that strip.
  const ob = await ev<any>('w => w.overlay.getBounds()')
  expect(ob).toMatchObject({ x: 0, y: 0 })
  expect(ob.width).toBeGreaterThanOrEqual(width + 48) // the Space rail (SPACE_RAIL_PX = 48) rides inside the floating sidebar
  expect(ob.width).toBeLessThan(width + 48 + 60)
  expect(await ev<number>('w => w.activeLive().view.getBounds().width')).toBeGreaterThan(width) // page untouched

  // Typing in the floating panel holds it open even after the pointer leaves.
  await ev('w => { w.testCursor = { x: 120, y: 400 }; w.edges.pointerInside(w.tabsSide, true); w.edgeHold(w.tabsSide, "typing", true) }')
  await new Promise((r) => setTimeout(r, 100))
  await ev('w => { w.testCursor = { x: 900, y: 400 }; w.edges.pointerInside(w.tabsSide, false) }')
  await new Promise((r) => setTimeout(r, 700))
  expect((await view()).visible).toBe(true)

  // Release the hold → hides after the hide delay; the overlay goes away and gets out of the way.
  await ev('w => w.edgeHold(w.tabsSide, "typing", false)')
  await expect.poll(async () => (await view()).visible, { timeout: 3000 }).toBe(false)
  await expect.poll(() => ev<boolean>('w => w.overlay.getVisible()')).toBe(false)
})

test('edge reveal: brushing past the edge does nothing, a deliberate dwell reveals, leaving hides', async () => {
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  const view = () => ev<any>('w => w.edges.view(w.tabsSide)')
  await ev('w => { w.edges.setMode(w.tabsSide, "auto"); w.testCursor = { x: 900, y: 400 } }')
  await expect.poll(async () => (await view()).visible).toBe(false)

  // Brush: 40ms at the edge, then away — under the 120ms reveal delay.
  await ev('w => { w.testCursor = { x: 2, y: 400 } }')
  await new Promise((r) => setTimeout(r, 40))
  await ev('w => { w.testCursor = { x: 900, y: 400 } }')
  await new Promise((r) => setTimeout(r, 250))
  expect((await view()).visible).toBe(false)

  // Deliberate: dwell at the edge.
  await ev('w => { w.testCursor = { x: 2, y: 400 } }')
  await expect.poll(async () => (await view()).visible, { timeout: 2000 }).toBe(true)
  expect(await ev<string | null>('w => w.overlayHost.kind')).toBe('sidebar')

  // Move into the panel, then onto the page → hides after the hide delay.
  await ev('w => { w.testCursor = { x: 120, y: 400 } }')
  await new Promise((r) => setTimeout(r, 400))
  expect((await view()).visible).toBe(true)
  await ev('w => { w.testCursor = { x: 900, y: 400 } }')
  await expect.poll(async () => (await view()).visible, { timeout: 2000 }).toBe(false)
  await ev('w => { w.testCursor = undefined }')
})
