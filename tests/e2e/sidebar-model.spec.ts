/**
 * Sigma-style sidebar, main/model side: folders, duplicate, subpages on ⌘-click, locked refusal, Space
 * soft-delete + Undo (button path and ⌘Z), Quick Search, sidebar intents, Space rail geometry and
 * per-Space extension storage. Everything is driven through window.browserAPI.invoke from the chrome
 * renderer (the real IPC path: sender gate + zod) and asserted on the snapshot / model.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PER_SPACE_UNSUPPORTED_MESSAGE } from '../../src/shared/extensions'
import { SPACE_RAIL_PX } from '../../src/shared/layout'
import { FIX, launch, profileId, serve } from './helpers/extensions'

test.describe.configure({ mode: 'serial' })

const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title><body>${t}</body>`)}`
const userData = mkdtempSync(join(tmpdir(), 'lumen-sbm-'))
let app: ElectronApplication
let server: Server
let pageUrl: string

/** Invoke an IPC channel from the chrome renderer, exactly like the sidebar does. */
const ipc = <T = unknown>(channel: string, payload?: unknown): Promise<T> =>
  app.evaluate(
    (_e, [c, p]) => {
      const w = (globalThis as any).__lumen.focused()
      const arg = p === undefined ? 'undefined' : JSON.stringify(p)
      return w.chrome.webContents.executeJavaScript(`window.browserAPI.invoke(${JSON.stringify(c)}, ${arg})`)
    },
    [channel, payload] as const,
  ) as Promise<T>

const snap = () => ipc<any>('state:get')
const main = <T>(fn: string, arg?: unknown) =>
  app.evaluate(
    (_e, [src, a]) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', 'L', 'arg', `return (${src})(w, core, L, arg)`)(L.focused(), L.core, L, a)
    },
    [fn, arg] as const,
  ) as Promise<T>

async function start() {
  app = await launch(userData, pageUrl)
  await expect.poll(() => main<boolean>('(w) => !!w'), { timeout: 20_000 }).toBe(true)
}
async function quit() {
  await app.evaluate(({ app }) => app.quit())
  await app.waitForEvent('close').catch(() => {})
}

/** Open tabs of the active Space in model order (top-level sequence not needed here). */
const tabsOf = async (spaceId?: string) => {
  const s = await snap()
  const id = spaceId ?? s.activeSpaceId
  return (s.tabs as any[]).filter((t) => t.spaceId === id)
}
const newTab = async (title: string, extra: Record<string, unknown> = {}) => {
  const before = new Set((await snap()).tabs.map((t: any) => t.id))
  await ipc('tab:create', { url: page(title), activate: false, ...extra })
  return (await snap()).tabs.find((t: any) => !before.has(t.id)).id as string
}

test.beforeAll(async () => {
  const s = await serve()
  server = s.server
  pageUrl = s.url
  await start()
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

test('folders: create from tabs, rename, collapse, move in/out, reorder, count, delete', async () => {
  const [a, b, c, d] = [await newTab('A'), await newTab('B'), await newTab('C'), await newTab('D')]
  const { folderId } = await ipc<{ folderId: string }>('folder:create', { tabIds: [b, c], name: 'Reading' })
  let s = await snap()
  expect(s.folders.find((f: any) => f.id === folderId)).toMatchObject({ name: 'Reading', collapsed: false, spaceId: s.activeSpaceId })
  expect(s.tabs.filter((t: any) => t.folderId === folderId).map((t: any) => t.id).sort()).toEqual([b, c].sort())
  expect(s.tabs.find((t: any) => t.id === a).folderId).toBeNull()

  await ipc('folder:rename', { folderId, name: 'Papers' })
  await ipc('folder:setCollapsed', { folderId, collapsed: true })
  s = await snap()
  expect(s.folders.find((f: any) => f.id === folderId)).toMatchObject({ name: 'Papers', collapsed: true })

  // into the folder at the top, then back out to the very top
  await ipc('tab:move', { tabId: d, folderId, index: 0 })
  s = await snap()
  expect(s.tabs.filter((t: any) => t.folderId === folderId).sort((x: any, y: any) => x.order - y.order).map((t: any) => t.id)).toEqual([d, b, c])
  await ipc('tab:move', { tabId: d, folderId: null, index: 0 })
  expect((await snap()).tabs.find((t: any) => t.id === d).folderId).toBeNull()

  // duplicate: same URL, right below, same folder
  const url = (await snap()).tabs.find((t: any) => t.id === b).url
  await ipc('tab:duplicate', { tabId: b })
  s = await snap()
  const dup = s.tabs.find((t: any) => t.url === url && t.id !== b)
  expect(dup).toBeTruthy()
  expect(dup.folderId).toBe(folderId)
  const inside = s.tabs.filter((t: any) => t.folderId === folderId).sort((x: any, y: any) => x.order - y.order).map((t: any) => t.id)
  expect(inside).toEqual([b, dup.id, c])
  expect(s.activeTabId).toBe(dup.id)

  // move the folder to the top, then delete it: its tabs stay, in place
  await ipc('folder:move', { folderId, index: 0 })
  await ipc('folder:delete', { folderId })
  s = await snap()
  expect(s.folders.filter((f: any) => f.id === folderId)).toHaveLength(0)
  for (const id of [b, dup.id, c]) expect(s.tabs.find((t: any) => t.id === id).folderId).toBeNull()
  const top = s.tabs.filter((t: any) => t.spaceId === s.activeSpaceId && !t.pinned && !t.parentId).sort((x: any, y: any) => x.order - y.order).map((t: any) => t.id)
  expect(top.indexOf(b) + 1).toBe(top.indexOf(dup.id))
  expect(top.indexOf(dup.id) + 1).toBe(top.indexOf(c))

  // delete + close tabs: they are archived (Done), not just closed
  const { folderId: f2 } = await ipc<{ folderId: string }>('folder:create', { tabIds: [a, d], name: 'Temp' })
  await ipc('folder:delete', { folderId: f2, closeTabs: true })
  s = await snap()
  expect(s.tabs.find((t: any) => t.id === a)).toBeUndefined()
  expect(s.tabs.find((t: any) => t.id === d)).toBeUndefined()
  const archived = await ipc<any[]>('archive:list', {})
  expect(archived.map((x) => x.id)).toEqual(expect.arrayContaining([a, d]))
  expect(s.toasts.some((t: any) => t.kind === 'archived')).toBe(true)
})

test('folders refuse locked tabs and subpages; bad ids are rejected by the IPC layer', async () => {
  const lockedId = await newTab('L')
  await ipc('tab:lock', { tabId: lockedId })
  const parent = await newTab('P')
  const child = await newTab('Kid', { parentId: parent })
  const { folderId } = await ipc<{ folderId: string }>('folder:create', { tabIds: [lockedId, child, parent] })
  const s = await snap()
  expect(s.tabs.filter((t: any) => t.folderId === folderId).map((t: any) => t.id)).toEqual([parent]) // parent in; locked + subpage skipped
  expect(s.tabs.find((t: any) => t.id === child)).toMatchObject({ parentId: parent, folderId: null }) // the subpage follows its parent
  await expect(ipc('tab:move', { tabId: lockedId, folderId, index: 0 })).rejects.toThrow()
  await expect(ipc('folder:rename', { folderId: 'nope', name: 'x' })).rejects.toThrow()
  await expect(ipc('folder:create', { tabIds: 'bad' })).rejects.toThrow() // zod
  await ipc('folder:delete', { folderId })
  await ipc('tab:unlock', { tabId: lockedId })
})

test('locked tabs: Done and ⌘W refuse with a gentle toast', async () => {
  const id = await newTab('Locked tab')
  await ipc('tab:lock', { tabId: id })
  await ipc('tab:archive', { tabId: id })
  let s = await snap()
  expect(s.tabs.find((t: any) => t.id === id)).toBeTruthy()
  const toast = s.toasts.find((t: any) => t.kind === 'locked' && t.tabId === id)
  expect(toast.text).toBe('Locked: unlock to close')
  await ipc('toast:dismiss', { id: toast.id })
  await ipc('tab:activate', { tabId: id })
  await ipc('command:run', { id: 'tab.close' })
  s = await snap()
  expect(s.tabs.find((t: any) => t.id === id)).toBeTruthy()
  expect(s.toasts.find((t: any) => t.kind === 'locked')?.text).toBe('Locked: unlock to close')
  await ipc('tab:unlock', { tabId: id })
})

test('⌘-click opens a subpage under its tab (setting on), a plain background tab otherwise', async () => {
  const link = `<title>Links</title><a href="/next" style="position:fixed;inset:0;display:block;font-size:40px">go</a>`
  server.removeAllListeners('request')
  server.on('request', (req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url === '/next' ? '<title>Next</title>next' : link)
  })
  await ipc('tab:navigate', { input: pageUrl })
  await expect.poll(() => main<string>('(w) => w.activeTab()?.title ?? ""'), { timeout: 15_000 }).toBe('Links')
  const opener = (await snap()).activeTabId as string
  const cmdClick = () =>
    main<void>(`(w) => {
      const wc = w.activeLive().wc
      const ev = { x: 60, y: 60, button: 'left', clickCount: 1, modifiers: ['meta'] }
      wc.sendInputEvent({ type: 'mouseMove', x: 60, y: 60 })
      wc.sendInputEvent({ type: 'mouseDown', ...ev })
      wc.sendInputEvent({ type: 'mouseUp', ...ev })
    }`)

  expect((await snap()).settings.sidebar.subpagesOnCmdClick).toBe(true)
  await cmdClick()
  await expect.poll(async () => (await snap()).tabs.some((t: any) => t.parentId === opener), { timeout: 10_000 }).toBe(true)
  let s = await snap()
  const sub = s.tabs.find((t: any) => t.parentId === opener)
  expect(sub.folderId).toBeNull()
  expect(s.activeTabId).toBe(opener) // opened in the background
  // subpages behave like normal tabs: collapse the parent, close the subpage
  await ipc('tab:setCollapsed', { tabId: opener, collapsed: true })
  expect((await snap()).tabs.find((t: any) => t.id === opener).collapsed).toBe(true)
  await ipc('tab:setCollapsed', { tabId: opener, collapsed: false })
  await ipc('tab:close', { tabId: sub.id })
  expect((await snap()).tabs.some((t: any) => t.id === sub.id)).toBe(false)

  await ipc('settings:set', { patch: { sidebar: { subpagesOnCmdClick: false } } })
  const before = new Set((await snap()).tabs.map((t: any) => t.id))
  await cmdClick()
  await expect.poll(async () => (await snap()).tabs.some((t: any) => !before.has(t.id)), { timeout: 10_000 }).toBe(true)
  const plain = (await snap()).tabs.find((t: any) => !before.has(t.id))
  expect(plain.parentId).toBeNull()
  await ipc('settings:set', { patch: { sidebar: { subpagesOnCmdClick: true } } })

  // A locked opener takes ⌘-clicked links as subpages too (the subpage stays unlocked; locking keeps children).
  await ipc('tab:lock', { tabId: opener })
  await cmdClick()
  await expect.poll(async () => (await snap()).tabs.some((t: any) => t.parentId === opener), { timeout: 10_000 }).toBe(true)
  const lockedSub = (await snap()).tabs.find((t: any) => t.parentId === opener)
  expect(lockedSub.pinned).toBe(false)
  expect((await snap()).tabs.find((t: any) => t.id === opener).pinned).toBe(true)
  await ipc('tab:unlock', { tabId: opener })
  expect((await snap()).tabs.find((t: any) => t.id === lockedSub.id).parentId).toBe(opener) // unlocking keeps it too
  await ipc('tab:close', { tabId: lockedSub.id })
})

test('Space delete is soft: Undo restores tabs and order, dismissing purges, ⌘Z only from Lumen UI', async () => {
  const mk = async (name: string) => {
    await ipc('space:create', { name, color: '#8a9a7b', activate: true })
    const sp = (await snap()).spaces.find((x: any) => x.name === name)
    const t1 = await newTab(`${name}-1`)
    const t2 = await newTab(`${name}-2`)
    return { id: sp.id as string, t1, t2 }
  }
  const order = async () => (await snap()).spaces.filter((x: any) => x.kind === undefined || x.kind === 'normal').map((x: any) => x.name)
  const doomed = await mk('Doomed')
  const after = await mk('After')
  await ipc('space:activate', { spaceId: doomed.id })
  const names = await order()
  expect(names.slice(-2)).toEqual(['Doomed', 'After'])

  await ipc('space:delete', { spaceId: doomed.id })
  let s = await snap()
  expect(s.spaces.some((x: any) => x.id === doomed.id)).toBe(false)
  expect(s.toasts.some((t: any) => t.kind === 'spaceDeleted' && t.spaceId === doomed.id && t.text === 'Space deleted')).toBe(true)

  await ipc('space:restore', { spaceId: doomed.id })
  s = await snap()
  expect(await order()).toEqual(names)
  expect(s.activeSpaceId).toBe(doomed.id)
  expect(s.tabs.filter((t: any) => t.spaceId === doomed.id).map((t: any) => t.id).sort()).toEqual([doomed.t1, doomed.t2].sort())
  expect(s.toasts.some((t: any) => t.kind === 'spaceDeleted')).toBe(false) // the toast is consumed
  await expect(ipc('space:restore', { spaceId: doomed.id })).rejects.toThrow() // nothing left to restore

  // dismissing the toast (what its expiry does) purges for good
  await ipc('space:delete', { spaceId: doomed.id })
  const toastId = (await snap()).toasts.find((t: any) => t.kind === 'spaceDeleted').id
  await ipc('toast:dismiss', { id: toastId })
  await expect(ipc('space:restore', { spaceId: doomed.id })).rejects.toThrow()

  // ⌘Z from a web page never restores
  await ipc('space:activate', { spaceId: after.id })
  await ipc('space:delete', { spaceId: after.id })
  await main(`(w) => { const wc = w.activeLive()?.wc; if (wc) { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['meta'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['meta'] }) } }`)
  await new Promise((r) => setTimeout(r, 300))
  expect((await snap()).spaces.some((x: any) => x.id === after.id)).toBe(false)
  // ... nor does ⌘Z while a text field in Lumen's UI has focus
  const blocked = await main<boolean>(`async (w) => {
    const wc = w.chrome.webContents
    await wc.executeJavaScript("(() => { const i = document.createElement('input'); i.id = '__undo_probe'; document.body.appendChild(i); i.focus(); return 1 })()")
    const r = await w.undoFromUi(wc)
    await wc.executeJavaScript("document.getElementById('__undo_probe').remove()")
    return r
  }`)
  expect(blocked).toBe(false)
  expect((await snap()).spaces.some((x: any) => x.id === after.id)).toBe(false)
  // ... but ⌘Z from the chrome renderer does (a real key event through before-input-event)
  await main(`(w) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['meta'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['meta'] }) }`)
  await expect.poll(async () => (await snap()).spaces.some((x: any) => x.id === after.id), { timeout: 5000 }).toBe(true)
  expect((await snap()).tabs.filter((t: any) => t.spaceId === after.id).map((t: any) => t.id).sort()).toEqual([after.t1, after.t2].sort())
  // the inbox and quick search cannot be deleted
  const inbox = (await snap()).spaces.find((x: any) => x.kind === 'inbox')
  await expect(ipc('space:delete', { spaceId: inbox.id })).rejects.toThrow()
  await ipc('space:delete', { spaceId: after.id }) // leave one soft-deleted Space for the restart check below
  await ipc('space:restore', { spaceId: after.id })
})

test('Quick Search: lazy temporary Space, outside ⌘1–9 / palette lists, cleared when left', async () => {
  const normalBefore = (await snap()).spaces.filter((x: any) => x.kind !== 'inbox' && x.kind !== 'quick').map((x: any) => x.id)
  expect((await snap()).spaces.some((x: any) => x.kind === 'quick')).toBe(false) // lazy
  const home = (await snap()).activeSpaceId

  await ipc('space:toggleQuick')
  let s = await snap()
  const quick = s.spaces.find((x: any) => x.kind === 'quick')
  expect(quick).toBeTruthy()
  expect(s.activeSpaceId).toBe(quick.id)
  expect(await main<string | null>('(w) => w.overlayHost.kind')).toBe('palette') // ⌘T opened in it
  const idx = await ipc<any>('palette:index')
  expect(idx.spaces.some((x: any) => x.kind === 'quick')).toBe(false)
  // ⌘1..9 only reach the normal Spaces
  const reach = await main<(string | null)[]>(`(w, core) => [0,1,2,3,4,5,6,7,8].map((i) => { const before = core.model.activeSpaceId; w.run('space.' + (i + 1)); return core.model.activeSpaceId === before ? null : core.model.activeSpaceId })`)
  expect(reach.filter(Boolean).every((id) => normalBefore.includes(id!))).toBe(true)
  expect(reach.filter(Boolean).length).toBeGreaterThanOrEqual(1)

  // enter again, open tabs in it, then the toggle clears them and returns to the previous Space
  await ipc('space:activate', { spaceId: home })
  await ipc('space:toggleQuick')
  await ipc('overlay:close')
  const qt = await newTab('Quick one')
  await ipc('tab:activate', { tabId: qt })
  s = await snap()
  expect(s.tabs.find((t: any) => t.id === qt).spaceId).toBe(quick.id)
  await ipc('command:run', { id: 'space.quickSearch' }) // same toggle through the command (⌥⌘K)
  s = await snap()
  expect(s.activeSpaceId).toBe(home)
  expect(s.tabs.some((t: any) => t.id === qt)).toBe(false)
  expect(s.tabs.some((t: any) => t.spaceId === quick.id)).toBe(false)
  expect((await ipc<any[]>('archive:list', {})).some((x) => x.id === qt)).toBe(false) // closed, not archived
  expect(s.spaces.find((x: any) => x.id === quick.id)).toBeTruthy() // the Space itself stays for next time

  // switching to any other Space leaves it as well
  await ipc('space:toggleQuick')
  await ipc('overlay:close')
  const q2 = await newTab('Quick two')
  const other = normalBefore.find((id: string) => id !== home)!
  await ipc('space:activate', { spaceId: other })
  s = await snap()
  expect(s.tabs.some((t: any) => t.id === q2)).toBe(false)
  expect(s.activeSpaceId).toBe(other)
  await ipc('space:activate', { spaceId: home })
})

test('commands: New Space / New Folder send sidebar:intent; Password Manager opens Settings when none is chosen', async () => {
  await ipc('settings:set', { patch: { sidebar: { mode: 'pinned' } } })
  await main(`(w) => w.chrome.webContents.executeJavaScript("window.__intents = []; window.browserAPI.on('sidebar:intent', (i) => window.__intents.push(i)); 1")`)
  const intents = () => main<any[]>('(w) => w.chrome.webContents.executeJavaScript("window.__intents")')
  const space = (await snap()).activeSpaceId
  await ipc('command:run', { id: 'space.new' })
  await ipc('command:run', { id: 'folder.new' })
  await expect.poll(intents).toEqual([{ kind: 'newSpace' }, { kind: 'newFolder', spaceId: space }])

  // auto-hide with the sidebar hidden: the command reveals it and the floating sidebar gets the intent
  await ipc('settings:set', { patch: { sidebar: { mode: 'auto' } } })
  await main('(w) => { w.testFocused = true; w.testCursor = { x: 600, y: 300 } }')
  await expect.poll(() => main<boolean>('(w) => w.edges.view(w.tabsSide).visible')).toBe(false)
  await ipc('command:run', { id: 'folder.new' })
  await expect.poll(() => main<boolean>('(w) => w.edges.view(w.tabsSide).visible')).toBe(true)
  expect(await main<string | null>('(w) => w.overlayHost.kind')).toBe('sidebar')
  await ipc('settings:set', { patch: { sidebar: { mode: 'pinned' } } })

  // Password Manager with nothing chosen: Settings → Extensions + a toast
  expect((await snap()).settings.extensions.passwordManagerId).toBe('')
  const r = await ipc<any>('extensions:openPasswordManager')
  expect(r.ok).toBe(false)
  const s = await snap()
  expect(s.tabs.some((t: any) => t.url.startsWith('lumen://settings') && t.url.endsWith('#extensions'))).toBe(true)
  expect(s.toasts.some((t: any) => /password manager/i.test(t.text))).toBe(true)
  await ipc('tab:activate', { tabId: s.tabs.find((t: any) => t.url.startsWith('http')).id })
})

test('Space rail: docked width is rail + column; kept rail shifts the page card; floating sidebar sits next to it', async () => {
  const W = (await snap()).settings.sidebar.width as number
  const inset = (await snap()).settings.appearance.pageInset as number
  const border = inset > 0 ? 1 : 0
  await ipc('settings:set', { patch: { sidebar: { mode: 'pinned', keepRailVisible: false } } })
  expect((await snap()).rail).toEqual({ width: SPACE_RAIL_PX, keptVisible: false })
  expect(await main<number>('(w) => w.contentRect.x')).toBe(W + SPACE_RAIL_PX + border)

  await ipc('settings:set', { patch: { sidebar: { mode: 'auto', keepRailVisible: false } } })
  await main('(w) => { w.testFocused = true; w.testCursor = { x: 700, y: 300 } }')
  await expect.poll(() => main<boolean>('(w) => w.edges.view(w.tabsSide).visible')).toBe(false)
  expect(await main<number>('(w) => w.contentRect.x')).toBe(inset + border)
  const floatAlone = await main<any>('(w) => w.floatingSidebarRect()')
  expect(floatAlone.x).toBe(0)
  expect(floatAlone.width).toBe(W + SPACE_RAIL_PX + inset + 16) // rail rides inside the floating sidebar

  await ipc('settings:set', { patch: { sidebar: { keepRailVisible: true } } })
  expect((await snap()).rail).toEqual({ width: SPACE_RAIL_PX, keptVisible: true })
  expect(await main<number>('(w) => w.contentRect.x')).toBe(SPACE_RAIL_PX + border)
  const floatKept = await main<any>('(w) => w.floatingSidebarRect()')
  expect(floatKept.x).toBe(SPACE_RAIL_PX)
  expect(floatKept.width).toBe(W + inset + 16)
  // the edge reveal still works and opens the tab column next to the rail
  await main('(w) => { w.testCursor = { x: 1, y: 300 } }')
  await expect.poll(() => main<boolean>('(w) => w.edges.view(w.tabsSide).visible'), { timeout: 3000 }).toBe(true)
  expect(await main<string | null>('(w) => w.overlayHost.kind')).toBe('sidebar')
  expect((await main<any>('(w) => w.overlay.getBounds()')).x).toBe(SPACE_RAIL_PX)
  await main('(w) => { w.testCursor = { x: 900, y: 300 } }')
  await expect.poll(() => main<boolean>('(w) => w.edges.view(w.tabsSide).visible'), { timeout: 3000 }).toBe(false)

  // the kept rail only exists in auto-hide mode
  await ipc('settings:set', { patch: { sidebar: { mode: 'pinned' } } })
  expect((await snap()).rail.keptVisible).toBe(false)
  expect(await main<number>('(w) => w.contentRect.x')).toBe(W + SPACE_RAIL_PX + border)
  await ipc('settings:set', { patch: { sidebar: { mode: 'pinned', keepRailVisible: false } } })
  await main('(w) => { w.testCursor = undefined; w.testFocused = undefined }')
})

test('extensions per Space: pinning works, specific-Space mode is stored but reported as unsupported', async () => {
  const pid = await profileId(app)
  expect(await main<any>(`(w, core, L, a) => L.extensions.install(a, '${pid}')`, FIX.basic)).toEqual({ ok: true })
  const spaces = (await snap()).spaces.filter((x: any) => x.kind !== 'inbox' && x.kind !== 'quick') as any[]
  const [s1, s2] = spaces
  const info = async () => (await ipc<any[]>('extensions:list', { profileId: pid })).find((e) => e.id === FIX.basic)

  expect(await info()).toMatchObject({ spaces: 'all', pinnedSpaceIds: [] })
  await ipc('extensions:pinToSpace', { id: FIX.basic, spaceId: s1.id, pinned: true })
  await ipc('extensions:pinToSpace', { id: FIX.basic, spaceId: s2.id, pinned: true })
  expect((await info()).pinnedSpaceIds.sort()).toEqual([s1.id, s2.id].sort())
  await ipc('extensions:pinToSpace', { id: FIX.basic, spaceId: s2.id, pinned: false })
  expect((await info()).pinnedSpaceIds).toEqual([s1.id])

  expect(await ipc('extensions:setSpaces', { id: FIX.basic, profileId: pid, spaces: 'all' })).toEqual({ ok: true })
  const r = await ipc<any>('extensions:setSpaces', { id: FIX.basic, profileId: pid, spaces: [s1.id] })
  expect(r).toEqual({ ok: false, error: PER_SPACE_UNSUPPORTED_MESSAGE })
  expect(await info()).toMatchObject({ spaces: [s1.id], spacesNote: PER_SPACE_UNSUPPORTED_MESSAGE }) // remembered, with the honest note
  await expect(ipc('extensions:pinToSpace', { id: FIX.basic, spaceId: 'nope', pinned: true })).rejects.toThrow()
})

test('Password Manager opens the chosen extension popup for the active web tab', async () => {
  await ipc('settings:set', { patch: { extensions: { passwordManagerId: FIX.basic } } })
  await ipc('tab:navigate', { input: pageUrl })
  await expect.poll(() => main<string>('(w) => w.activeTab()?.title ?? ""'), { timeout: 15_000 }).toBe('Links')
  const r = await ipc<any>('extensions:openPasswordManager')
  expect(r).toEqual({ ok: true })
  await expect.poll(() => main<string | undefined>('(w, c, L) => L.extensions.lastPopup()?.extensionId'), { timeout: 10_000 }).toBe(FIX.basic)
  await ipc('overlay:close')
  // an extension that is not installed here: Settings + toast, no popup
  await ipc('settings:set', { patch: { extensions: { passwordManagerId: 'z'.repeat(32) } } })
  expect((await ipc<any>('extensions:openPasswordManager')).ok).toBe(false)
  await ipc('settings:set', { patch: { extensions: { passwordManagerId: '' } } })
})

test('folders, Space order, restored Spaces and the extension choices survive a restart', async () => {
  const [t1, t2] = [await newTab('Persist 1'), await newTab('Persist 2')]
  const { folderId } = await ipc<{ folderId: string }>('folder:create', { tabIds: [t1, t2], name: 'Keep me' })
  await ipc('folder:setCollapsed', { folderId, collapsed: true })
  // a Space deleted and restored must be exactly as before after the restart
  const before = await snap()
  const target = before.spaces.filter((x: any) => x.kind !== 'inbox' && x.kind !== 'quick')[1]
  const targetTabs = before.tabs.filter((t: any) => t.spaceId === target.id).map((t: any) => ({ id: t.id, order: t.order }))
  const names = before.spaces.filter((x: any) => x.kind !== 'quick').map((x: any) => x.name)
  await ipc('space:delete', { spaceId: target.id })
  await ipc('space:restore', { spaceId: target.id })
  await quit()
  await start()
  const s = await snap()
  expect(s.folders.find((f: any) => f.id === folderId)).toMatchObject({ name: 'Keep me', collapsed: true })
  expect(s.tabs.filter((t: any) => t.folderId === folderId).sort((a: any, b: any) => a.order - b.order).map((t: any) => t.id)).toEqual([t1, t2])
  expect(s.spaces.filter((x: any) => x.kind !== 'quick').map((x: any) => x.name)).toEqual(names)
  expect(s.tabs.filter((t: any) => t.spaceId === target.id).map((t: any) => ({ id: t.id, order: t.order }))).toEqual(targetTabs)
  expect(s.activeSpaceId).toBeTruthy()
  // Quick Search never survives a restart with tabs in it
  expect(s.tabs.some((t: any) => s.spaces.find((x: any) => x.id === t.spaceId)?.kind === 'quick')).toBe(false)
  // extension choices persisted by migration 9
  const pid = await profileId(app)
  const info = (await ipc<any[]>('extensions:list', { profileId: pid })).find((e) => e.id === FIX.basic)
  expect(info.pinnedSpaceIds).toHaveLength(1)
  expect(Array.isArray(info.spaces)).toBe(true)
})
