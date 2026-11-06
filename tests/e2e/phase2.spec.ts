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
  expect(s.spaces.map((x: any) => x.name)).toEqual(['Physics', 'Apps', 'School'])
  expect(new Set(s.spaces.map((x: any) => x.partition)).size).toBe(3)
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
  expect(await ev<number>('w => w.win.contentView.children.length')).toBe(2) // chrome + overlay, no page

  await ev('w => w.run("space.1")')
  await expect.poll(activeTitle).toBe('Second') // remembers the Space's last active tab
})

test('Spaces have separate cookie jars', async () => {
  const parts = (await snap()).spaces.map((x: any) => x.partition)
  const result = await app.evaluate(async ({ session }, [a, b]) => {
    await session.fromPartition(a!).cookies.set({ url: 'https://example.com', name: 'who', value: 'physics' })
    const inA = await session.fromPartition(a!).cookies.get({ url: 'https://example.com' })
    const inB = await session.fromPartition(b!).cookies.get({ url: 'https://example.com' })
    return { a: inA.length, b: inB.length }
  }, parts)
  expect(result).toEqual({ a: 1, b: 0 })
})

test('pinning, folders and moving a tab to another Space', async () => {
  const s = await snap()
  const [home, second] = s.tabs.filter((t: any) => t.spaceId === s.activeSpaceId).sort((a: any, b: any) => a.createdAt - b.createdAt)
  await ev(`(w, core, id) => core.model.pinTab(id)`, home.id)
  let t = (await snap()).tabs.find((x: any) => x.id === home.id)
  expect(t.pinned).toBe(true)
  expect(t.pinnedUrl).toBe(t.url)

  const folderId = await ev<string>(`(w, core, a) => core.model.createFolder({ spaceId: a.space, tabIds: [a.id] }).id`, { space: s.activeSpaceId, id: second.id })
  t = (await snap()).tabs.find((x: any) => x.id === second.id)
  expect(t.folderId).toBe(folderId)

  // Move "Second" to Apps via the same IPC path the sidebar uses.
  const apps = s.spaces[1].id
  await ev(`(w, core, a) => core.model.moveTab(a.id, { spaceId: a.apps, folderId: null, index: 0 })`, { id: second.id, apps })
  t = (await snap()).tabs.find((x: any) => x.id === second.id)
  expect(t.spaceId).toBe(apps)
  expect(t.folderId).toBeNull()
  // Its live view (old partition) was dropped; it reloads in Apps' partition when shown.
  expect(t.live).toBe(false)
  await ev(`(w, core, id) => core.model.activateTab(id)`, second.id)
  expect(await ev<string>(`(w, core, id) => w.livePartition.get(id)`, second.id)).toBe(s.spaces[1].partition)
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
  expect(await ev<any>('w => w.overlay.getBounds()')).toMatchObject({ x: 0, y: 0, width })
  expect(await ev<number>('w => w.activeLive().view.getBounds().width')).toBeGreaterThan(width) // page untouched

  // Typing in the floating panel holds it open even after the pointer leaves.
  await ev('w => { w.testCursor = { x: 120, y: 400 }; w.edgePointer(w.tabsSide, true); w.edgeHold(w.tabsSide, "typing", true) }')
  await new Promise((r) => setTimeout(r, 100))
  await ev('w => { w.testCursor = { x: 900, y: 400 }; w.edgePointer(w.tabsSide, false) }')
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
