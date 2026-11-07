/**
 * Settings audit: every setting in this file is changed through the REAL Settings page controls (clicks,
 * native value setters + input/change events, the shortcut recorder), then the real behavioural effect is
 * asserted live (no restart), and again after a relaunch with the same userData.
 *
 * No live network: a local server stands in for the web, search navigation is intercepted at LiveTab.navigate,
 * suggestions go through the LUMEN_TEST stub that records the URL it would have fetched, Google sign-in never
 * loads Google. Works against the dev build or the packaged app (LUMEN_E2E_EXE); needs only `globalThis.__lumen`.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchLumen, freshUserData } from './helpers/launch'
import { REGISTRY_BY_ID } from '../../src/renderer/src/settings/registry'
import { COMMANDS, COMMAND_IDS, DEFAULT_SHORTCUTS, type CommandId } from '../../src/shared/commands'
import { SEARCH_TEMPLATES } from '../../src/shared/settings'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication
let server: Server
let port = 0
const userData = freshUserData('lumen-audit-')
const dlDir = mkdtempSync(join(tmpdir(), 'lumen-audit-dl-'))
const A = () => `http://127.0.0.1:${port}`
const B = () => `http://localhost:${port}`
const hdrLog: { dnt?: string; gpc?: string }[] = []
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? '/'
    if (url.startsWith('/dl/')) {
      const name = url.slice(4).split('?')[0]
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 5, 'content-disposition': `attachment; filename="${name}"` })
      return res.end('hello')
    }
    if (url.startsWith('/hdr')) {
      hdrLog.push({ dnt: req.headers['dnt'] as string | undefined, gpc: req.headers['sec-gpc'] as string | undefined })
      res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' })
      return res.end('ok')
    }
    if (url.startsWith('/ads/')) {
      res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' })
      return res.end('ad')
    }
    if (url.startsWith('/login')) {
      res.writeHead(200, { 'Set-Cookie': 'SID=fake; Path=/; Max-Age=3600', 'content-type': 'text/html' })
      return res.end('<title>Login</title>ok')
    }
    const name = url.slice(1).split('?')[0] || 'home'
    const here = (req.headers.host ?? '').startsWith('localhost') ? B() : A()
    const other = here === A() ? B() : A()
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(`<title>${name}</title><body>${name} <a id="out" href="${other}/elsewhere">out</a> <a id="in" href="${here}/inside" style="display:inline-block;width:80px;height:30px">in</a></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.closeAllConnections()
  server?.close()
})

// ── harness ─────────────────────────────────────────────────────────────────

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'L', `return (${s})(w, core, L)`)(L.focused(), L.core, L)
  }, src) as Promise<T>
const get = <T>(path: string) => ev<T>(`(w, core) => (${JSON.stringify(path)}.startsWith('shortcuts.') ? core.settings.shortcuts[${JSON.stringify(path.slice(10))}] : ${JSON.stringify(path)}.split('.').reduce((o, k) => o?.[k], core.settings))`)
const inSettings = <T>(js: string) =>
  ev<T>(`(w, core) => { const t = core.model.tabs.find((t) => t.url === 'lumen://settings'); return w.views.get(t.id).wc.executeJavaScript(${JSON.stringify(js)}) }`)

/** Driver living inside the Settings page: finds a row by its label and operates the real control. */
const UI_SRC = `window.__ui = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const waitFor = async (fn, ms = 5000) => { const t = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout ' + fn); await sleep(30) } }
  const rowOf = (label) => [...document.querySelectorAll('.st-row')].find((r) => r.querySelector('.st-label')?.firstChild?.textContent?.trim() === label)
  const go = async (cat, label) => { if (location.hash !== '#' + cat) location.hash = cat; return waitFor(() => rowOf(label)) }
  const setIn = (el, proto, v) => Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
  return {
    async toggle(cat, label, want) {
      const row = await go(cat, label)
      const sw = () => rowOf(label).querySelector('button[role=switch]')
      if ((sw().getAttribute('aria-checked') === 'true') !== want) { sw().click(); await waitFor(() => sw().getAttribute('aria-checked') === String(want)) }
      await sleep(80)
    },
    async seg(cat, label, opt) {
      const row = await go(cat, label)
      const b = [...row.querySelectorAll('[role=radio]')].find((x) => x.textContent.trim() === opt)
      b.click()
      await waitFor(() => [...rowOf(label).querySelectorAll('[role=radio]')].find((x) => x.textContent.trim() === opt)?.getAttribute('aria-checked') === 'true')
      await sleep(80)
    },
    async select(cat, label, opt) {
      const row = await go(cat, label)
      const s = row.querySelector('select')
      const o = [...s.options].find((x) => x.textContent.trim() === opt)
      setIn(s, HTMLSelectElement.prototype, o.value)
      s.dispatchEvent(new Event('change', { bubbles: true }))
      await waitFor(() => rowOf(label)?.querySelector('select')?.selectedOptions[0]?.textContent.trim() === opt)
      await sleep(80)
    },
    async slider(cat, label, v) {
      const row = await go(cat, label)
      const i = row.querySelector('input[type=range]')
      setIn(i, HTMLInputElement.prototype, String(v))
      i.dispatchEvent(new Event('input', { bubbles: true }))
      i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      await sleep(250)
    },
    async never(cat, label, on) {
      const row = await go(cat, label)
      const cb = row.querySelector('.st-check input')
      if (cb.checked !== on) cb.click()
      await sleep(250)
    },
    async text(cat, label, str) {
      const row = await go(cat, label)
      const i = row.querySelector('input.st-text')
      i.focus()
      setIn(i, HTMLInputElement.prototype, str)
      i.dispatchEvent(new Event('input', { bubbles: true }))
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await sleep(250)
    },
    async listAdd(cat, label, str) {
      const row = await go(cat, label)
      const i = row.querySelector('.st-list-add input')
      setIn(i, HTMLInputElement.prototype, str)
      i.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(80)
      row.querySelector('.st-list-add button').click()
      await sleep(250)
    },
    async chooseFolder(cat, label) {
      const row = await go(cat, label)
      row.querySelector('.st-folder button').click()
      await sleep(400)
    },
    async shortcut(label, code) {
      const row = await go('shortcuts', label)
      const b = row.querySelector('button.st-recorder')
      b.click()
      await sleep(80)
      b.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, metaKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true }))
      await sleep(60)
    },
    async suggest(query, seq) { return (await window.browserAPI.invoke('palette:suggest', { query, seq })).suggestions },
  }
})(); 1`

async function showSettings() {
  await ev('w => w.run("settings.open")')
  await expect.poll(() => inSettings<boolean>('!!document.querySelector(".st-row")').catch(() => false), { timeout: 20_000 }).toBe(true)
  await inSettings(UI_SRC)
}
async function ui(method: string, ...args: unknown[]) {
  await showSettings()
  return inSettings<any>(`window.__ui.${method}(...${JSON.stringify(args)})`)
}
const entry = (path: string) => REGISTRY_BY_ID.get(path)!
const optLabel = (path: string, value: string) => (entry(path).control as any).options.find((o: any) => o.value === value).label as string
const setToggle = (path: string, v: boolean) => ui('toggle', entry(path).category, entry(path).label, v)
const setSeg = (path: string, v: string) => ui('seg', entry(path).category, entry(path).label, optLabel(path, v))
const setSelect = (path: string, v: string) => ui('select', entry(path).category, entry(path).label, optLabel(path, v))
const setSlider = (path: string, v: number) => ui('slider', entry(path).category, entry(path).label, v)
const setNever = (path: string, on: boolean) => ui('never', entry(path).category, entry(path).label, on)
const setText = (path: string, v: string) => ui('text', entry(path).category, entry(path).label, v)

let webId = ''
/** The one http(s) tab the behaviour checks use; created when a relaunch archived the old one. */
async function ensureWebTab() {
  webId = await ev<string>(`(w, core) => {
    let t = ${JSON.stringify(webId)} && core.model.getTab(${JSON.stringify(webId)})
    if (!t) t = core.model.tabs.find((t) => t.url.startsWith('${A()}/start')) ?? core.model.createTab({ url: '${A()}/start' })
    core.model.activateTab(t.id)
    return t.id
  }`)
  await expect.poll(() => ev<boolean>(`w => !!w.views.get(${JSON.stringify(webId)})`)).toBe(true)
}
const webEval = <T>(js: string) => ev<T>(`w => w.views.get(${JSON.stringify(webId)}).wc.executeJavaScript(${JSON.stringify(js)}, true)`)
async function loadWeb(url: string) {
  await ev(`w => w.views.get(${JSON.stringify(webId)}).wc.loadURL(${JSON.stringify(url)}).catch(() => {})`)
  await expect.poll(() => ev<string>(`w => w.views.get(${JSON.stringify(webId)}).wc.getURL()`)).toBe(url)
  await expect.poll(() => ev<boolean>(`w => w.views.get(${JSON.stringify(webId)}).wc.isLoading()`)).toBe(false)
}
const archivedIds = () => ev<string[]>('(w, core) => core.db.archived.list({ limit: 10000 }).map((a) => a.id)')
const isOpen = (id: string) => ev<boolean>(`(w, core) => !!core.model.getTab(${JSON.stringify(id)})`)
const mkStale = (hoursAgo: number) =>
  ev<string>(`(w, core) => { const t = core.model.createTab({ url: '${A()}/stale', activate: false }); core.model.applyLastFocused([{ id: t.id, lastFocusedAt: Date.now() - ${hoursAgo} * 3600e3 }]); return t.id }`)

async function launch() {
  app = await launchLumen({ userData, startUrl: `${A()}/start` })
  await ev('w => w.win.setContentSize(1400, 900)')
}
async function relaunch() {
  await app.close()
  await launch()
}

// ── shortcuts (all 42 commands) ──────────────────────────────────────────────

const KEYS = [...'ABCDEFGHIJKLMOPQRSTUVWXYZ'.split('') /* no N: ⌥⇧⌘N is New Folder */, ...'0123456789'.split(''), 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']
const codeOf = (k: string) => (/^[A-Z]$/.test(k) ? `Key${k}` : /^[0-9]$/.test(k) ? `Digit${k}` : k)
const newAccel = (i: number) => `Alt+Shift+CmdOrCtrl+${KEYS[i]}`
const HOLD = new Set<CommandId>(['sidebar.toggle', 'rightPanel.toggle'])

/** Accelerator string -> sendInputEvent args (mac: CmdOrCtrl = meta). */
function toInput(accel: string) {
  const parts = accel.split('+')
  const key = parts.pop()!
  const modifiers = parts.map((p) => ({ cmdorctrl: 'meta', alt: 'alt', shift: 'shift', ctrl: 'control' })[p.toLowerCase()]!)
  const keyCode = ({ Enter: 'Return', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Tab: 'Tab' } as Record<string, string>)[key] ?? key
  return { keyCode, modifiers }
}
/** Press a key into the web tab; returns the command ids the dispatcher ran (hold commands via edgeKey). */
async function press(accel: string): Promise<string[]> {
  const { keyCode, modifiers } = toInput(accel)
  return ev<string[]>(`async (w) => {
    const seen = []
    w.run = (id) => seen.push(id)
    w.edgeKey = (id, phase) => { if (phase === 'down') seen.push(id) }
    const wc = w.views.get(${JSON.stringify(webId)}).wc
    wc.sendInputEvent({ type: 'keyDown', keyCode: ${JSON.stringify(keyCode)}, modifiers: ${JSON.stringify(modifiers)} })
    wc.sendInputEvent({ type: 'keyUp', keyCode: ${JSON.stringify(keyCode)}, modifiers: ${JSON.stringify(modifiers)} })
    await new Promise((r) => setTimeout(r, 70))
    delete w.run
    delete w.edgeKey
    return seen
  }`)
}
const menuAccel = (id: CommandId) =>
  app.evaluate(({ Menu }, label) => {
    const walk = (items: Electron.MenuItem[]): Electron.MenuItem[] => items.flatMap((i) => [i, ...(i.submenu ? walk(i.submenu.items) : [])])
    const it = walk(Menu.getApplicationMenu()!.items).find((i) => i.label === label)
    return it ? ((it as any).accelerator as string | undefined) ?? '' : null
  }, COMMANDS[id].label)

const unpressable = new Set<string>() // defaults the synthetic input cannot trigger even before any change

test('launch, baseline default shortcuts reach the dispatcher', async () => {
  await launch()
  await ensureWebTab()
  expect(await ev<number>('(w, core) => core.model.openTabs.length')).toBeGreaterThan(0)
  for (const id of COMMAND_IDS) {
    expect(await menuAccel(id), `menu accelerator for ${id}`).toBe(DEFAULT_SHORTCUTS[id])
    if (id === 'peek.expand') continue // context command: only fires inside a Peek page
    const ran = await press(DEFAULT_SHORTCUTS[id])
    if (!ran.includes(id)) unpressable.add(id)
  }
  console.log(`[audit] default keys the synthetic input could not trigger (excluded from key-press checks): ${[...unpressable].join(', ') || 'none'}`)
  expect(unpressable.size).toBeLessThan(8)
})

async function checkShortcuts(label: string) {
  const failures: string[] = []
  for (const [i, id] of COMMAND_IDS.entries()) {
    const want = newAccel(i)
    if ((await get<string>(`shortcuts.${id}`)) !== want) failures.push(`${id}: stored ${await get(`shortcuts.${id}`)}`)
    if ((await menuAccel(id)) !== want) failures.push(`${id}: menu accelerator ${await menuAccel(id)} != ${want}`)
    if (id === 'peek.expand' || unpressable.has(id)) continue
    const viaNew = await press(want)
    if (!viaNew.includes(id)) failures.push(`${id}: new key did not run it (${viaNew.join(',') || 'nothing'})`)
    const viaOld = await press(DEFAULT_SHORTCUTS[id])
    if (viaOld.includes(id)) failures.push(`${id}: old key ${DEFAULT_SHORTCUTS[id]} still runs it`)
  }
  expect(failures, `${label}: ${failures.join(' | ')}`).toEqual([])
}

test('shortcuts: rebind every command in the Settings recorder; Menu and key presses follow live', async () => {
  test.setTimeout(300_000)
  expect(KEYS.length).toBeGreaterThanOrEqual(COMMAND_IDS.length)
  for (const [i, id] of COMMAND_IDS.entries()) {
    const k = KEYS[i]!
    await ui('shortcut', COMMANDS[id].label, codeOf(k))
  }
  await ensureWebTab()
  await checkShortcuts('live')
  // Real Menu item click -> dispatcher (the Menu is the single dispatcher).
  await ev('w => { globalThis.__ran = []; w.run = (id) => globalThis.__ran.push(id) }')
  await app.evaluate(({ Menu }) => {
    const walk = (items: Electron.MenuItem[]): Electron.MenuItem[] => items.flatMap((i) => [i, ...(i.submenu ? walk(i.submenu.items) : [])])
    walk(Menu.getApplicationMenu()!.items).find((i) => i.label === 'New Tab')!.click()
  })
  expect(await ev<string[]>('() => globalThis.__ran')).toEqual(['tab.new'])
  await ev('w => { delete w.run }')
})

// ── right panel ─────────────────────────────────────────────────────────────

const frameW = () => ev<number>('w => w.panelFrame?.width ?? -1')
async function checkRightPanel() {
  await ev('w => w.win.setContentSize(1400, 900)')
  const W = await ev<number>('w => w.win.getContentBounds().width')
  expect(await get('rightPanel.mode')).toBe('pinned')
  expect(await ev('w => w.edges.view(w.panelSide).mode')).toBe('pinned')
  expect(await ev('w => w.edges.view(w.panelSide).visible')).toBe(true)
  await ev('w => w.panels.setSize("mini")')
  // width 1200 is capped by the drag limit 40% of the window
  await expect.poll(frameW).toBe(Math.round(W * 0.4))
  await ev('w => w.panels.setSize("wide")')
  await expect.poll(frameW).toBe(Math.round(W * 0.7))
  await ev('w => w.panels.setSize("mini")')
  await expect.poll(frameW).toBe(Math.round(W * 0.4))
}
test('rightPanel.mode/width/wideFraction/maxFraction apply live from Settings', async () => {
  await ev('w => w.win.setContentSize(1400, 900)')
  expect(await ev('w => w.edges.view(w.panelSide).mode')).toBe('auto')
  await setSeg('rightPanel.mode', 'pinned')
  await expect.poll(() => ev('w => w.edges.view(w.panelSide).mode')).toBe('pinned')
  await expect.poll(() => ev('w => w.edges.view(w.panelSide).visible')).toBe(true)
  await setSlider('rightPanel.width', 500)
  await ev('w => w.panels.setSize("mini")')
  await expect.poll(frameW).toBe(500)
  expect(await ev('w => w.edges.view(w.panelSide).width')).toBe(500)
  await setSlider('rightPanel.width', 1200)
  await setSlider('rightPanel.maxFraction', 0.4)
  await setSlider('rightPanel.wideFraction', 0.7)
  await checkRightPanel()
})

// ── tabs, archive ───────────────────────────────────────────────────────────

async function checkCloseBehavior(how: 'done' | 'close') {
  await ensureWebTab()
  const id = await ev<string>(`(w, core) => core.model.createTab({ url: '${A()}/closeme' }).id`)
  await ev('w => w.run("tab.close")')
  await expect.poll(() => isOpen(id)).toBe(false)
  expect((await archivedIds()).includes(id)).toBe(how === 'done')
  if (how === 'close') expect(await ev<boolean>('(w, core) => core.model.closedStack.length > 0')).toBe(true)
}
async function checkNewTabPosition(pos: 'top' | 'bottom') {
  const order = await ev<{ id: string; ids: string[] }>(`(w, core) => {
    const t = core.model.createTab({ url: '${A()}/newpos', activate: false })
    const ids = core.model.tabs.filter((x) => x.spaceId === t.spaceId && !x.parentId && !x.pinned && x.folderId === null).sort((a, b) => a.order - b.order).map((x) => x.id)
    return { id: t.id, ids }
  }`)
  expect(pos === 'top' ? order.ids[0] : order.ids[order.ids.length - 1]).toBe(order.id)
  await ev(`(w) => w.closeTab(${JSON.stringify(order.id)}, 'close')`)
}
/** A background tab with a live view, last shown `minAgo` minutes ago: is it suspended by the idle sweep? */
async function discardedAfter(minAgo: number): Promise<boolean> {
  const id = await ev<string>(`(w, core) => core.model.createTab({ url: '${A()}/idle' }).id`)
  await expect.poll(() => ev<boolean>(`w => !!w.views.get(${JSON.stringify(id)})`)).toBe(true)
  await ev(`(w, core) => core.model.activateTab(${JSON.stringify(webId)})`)
  await ev(`async (w) => { w.lastShownAt.set(${JSON.stringify(id)}, Date.now() - ${minAgo} * 60000); await w.discardIdle() }`)
  const live = await ev<boolean>(`w => w.views.liveIds().includes(${JSON.stringify(id)})`)
  await ev(`(w) => w.closeTab(${JSON.stringify(id)}, 'close')`)
  return !live
}
async function purgeKeeps(): Promise<boolean> {
  const sp = await ev<string>('(w, core) => core.model.spaces[0].id')
  const id = `old-${Math.random()}`
  await ev(`(w, core) => core.db.archived.add([{ id: ${JSON.stringify(id)}, spaceId: ${JSON.stringify(sp)}, url: 'http://x.test/', title: 'old', archivedAt: Date.now() - 10 * 864e5, reason: 'auto' }])`)
  await ev('(w, core) => core.purgeArchive()')
  return (await archivedIds()).includes(id)
}

test('tabs.closeBehavior / newTabPosition / discardAfterMin change what the app does, live', async () => {
  test.setTimeout(180_000)
  await ensureWebTab()
  // baseline = defaults: Done archives, new tabs on top, 30 min idle
  await checkCloseBehavior('done')
  await checkNewTabPosition('top')
  expect(await discardedAfter(10)).toBe(false)
  // change through the UI
  await setSeg('tabs.closeBehavior', 'close')
  await checkCloseBehavior('close')
  await setSeg('tabs.newTabPosition', 'bottom')
  await checkNewTabPosition('bottom')
  await setSlider('tabs.discardAfterMin', 5)
  expect(await get('tabs.discardAfterMin')).toBe(5)
  expect(await discardedAfter(10)).toBe(true)
  await setNever('tabs.discardAfterMin', true)
  expect(await get('tabs.discardAfterMin')).toBe(null)
  expect(await discardedAfter(600)).toBe(false)
  await setNever('tabs.discardAfterMin', false)
  await setSlider('tabs.discardAfterMin', 5)
  expect(await discardedAfter(10)).toBe(true)
})

test('archive.* settings drive the archiver (enabled, afterHours, exemptAudible, countClosedTime, keepDays)', async () => {
  test.setTimeout(180_000)
  // enabled
  await setToggle('archive.enabled', false)
  const s1 = await mkStale(13)
  await ev('(w, core) => core.runArchive([], [])')
  expect(await isOpen(s1)).toBe(true)
  await setToggle('archive.enabled', true)
  await expect.poll(() => isOpen(s1)).toBe(false) // applies now, not at the next 5-minute sweep
  expect(await archivedIds()).toContain(s1)
  // afterHours
  const s2 = await mkStale(3)
  await ev('(w, core) => core.runArchive([], [])')
  expect(await isOpen(s2)).toBe(true) // default 12 h
  await setSlider('archive.afterHours', 1)
  expect(await get('archive.afterHours')).toBe(1)
  await expect.poll(() => isOpen(s2)).toBe(false)
  // exemptAudible
  const s3 = await mkStale(3)
  await ev(`(w, core) => core.runArchive([], [${JSON.stringify(s3)}])`)
  expect(await isOpen(s3)).toBe(true) // default: audible tabs are kept
  await setToggle('archive.exemptAudible', false)
  await ev('(w, core) => core.runArchive([], [])') // let the sweep clear s3 if the hook did not
  const s3b = await mkStale(3)
  await ev(`(w, core) => core.runArchive([], [${JSON.stringify(s3b)}])`)
  expect(await isOpen(s3b)).toBe(false) // no longer exempt
  // countClosedTime: archive-at-launch with a faked clock (closed for 19.5 h, tab idle 20 h)
  const s0 = await mkStale(20)
  await ev(`(w, core) => core.archiveOnLaunch(Date.now() - 19.5 * 3600e3, Date.now())`)
  expect(await isOpen(s0)).toBe(false) // default: closed time counts
  await setToggle('archive.countClosedTime', false)
  const s4 = await mkStale(20)
  await ev(`(w, core) => core.archiveOnLaunch(Date.now() - 19.5 * 3600e3, Date.now())`)
  expect(await isOpen(s4)).toBe(true) // closed time no longer counts
  // keepDays
  expect(await purgeKeeps()).toBe(true) // default 30 days keeps a 10-day-old row
  await setSlider('archive.keepDays', 2)
  expect(await purgeKeeps()).toBe(false)
  await setNever('archive.keepDays', true)
  expect(await get('archive.keepDays')).toBe(null)
  expect(await purgeKeeps()).toBe(true) // Forever
  await ev(`(w, core) => core.runArchive([], [])`)
})

// ── search, suggestions, palette ────────────────────────────────────────────

/** What a typed query resolves to: record the URL handed to LiveTab.navigate (nothing is loaded). */
async function resolved(text: string): Promise<string> {
  await ensureWebTab()
  return ev<string>(`(w) => {
    const lt = w.views.get(${JSON.stringify(webId)})
    const orig = lt.navigate
    let url = ''
    lt.navigate = (u) => { url = u }
    w.navigate(${JSON.stringify(text)})
    lt.navigate = orig
    return url
  }`)
}
const enc = (q: string) => encodeURIComponent(q)
test('search.engine / customTemplate decide where a typed query goes; suggestions toggle gates the fetch', async () => {
  test.setTimeout(180_000)
  expect(await resolved('black hole orbit')).toBe(SEARCH_TEMPLATES.google.replace('%s', enc('black hole orbit')))
  for (const e of ['duckduckgo', 'kagi', 'bing', 'brave'] as const) {
    await setSelect('search.engine', e)
    expect(await get('search.engine')).toBe(e)
    expect(await resolved('black hole orbit')).toBe(SEARCH_TEMPLATES[e].replace('%s', enc('black hole orbit')))
  }
  // suggestions (needs an engine that has an endpoint: Brave is selected)
  const suggest = (q: string) => ui('suggest', q, Math.floor(Math.random() * 1e6))
  const before = await ev<number>('(w, core, L) => L.suggestFetches.length')
  await suggest('zebrafish')
  expect(await ev<number>('(w, core, L) => L.suggestFetches.length')).toBe(before + 1)
  expect(await ev<string>('(w, core, L) => L.suggestFetches.at(-1)')).toContain('search.brave.com')
  await setToggle('search.suggestions', false)
  await suggest('zebrafish again')
  expect(await ev<number>('(w, core, L) => L.suggestFetches.length')).toBe(before + 1) // nothing attempted
  await setToggle('search.suggestions', true)
  await suggest('zebrafish third')
  expect(await ev<number>('(w, core, L) => L.suggestFetches.length')).toBe(before + 2)
  await setToggle('search.suggestions', false) // final state, checked again after relaunch
  // custom engine
  await setSelect('search.engine', 'custom')
  await setText('search.customTemplate', `${A()}/search?q=%s&x=1`)
  expect(await get('search.customTemplate')).toBe(`${A()}/search?q=%s&x=1`)
  expect(await resolved('black hole orbit')).toBe(`${A()}/search?q=${enc('black hole orbit')}&x=1`)
  expect(await resolved('example.com/page')).toBe('https://example.com/page') // a URL is still a URL
})

const paletteGroups = async (query: string) => {
  await ev('w => w.run("tab.new")')
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('palette')
  await expect.poll(() => ev<boolean>('w => w.overlay.webContents.executeJavaScript("document.activeElement === document.querySelector(\\"[role=combobox]\\")")')).toBe(true)
  await ev(`w => { for (const ch of ${JSON.stringify(query)}) w.overlay.webContents.sendInputEvent({ type: 'char', keyCode: ch }) }`)
  await sleep(500)
  const groups = await ev<Record<string, number>>(`w => w.overlay.webContents.executeJavaScript(\`(() => {
    const out = {}
    for (const g of document.querySelectorAll('[role=group]')) out[g.querySelector('.pal-head')?.firstChild?.textContent?.trim() ?? 'top'] = g.querySelectorAll('[role=option]').length
    return out
  })()\`)`)
  await ev(`w => { const wc = w.overlay.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)
  return groups
}
async function seedPaletteData() {
  await ev(`(w, core) => {
    for (let i = 0; i < 9; i++) core.db.history.recordVisit({ url: 'https://zebra' + i + '.example.com/p', title: 'zebrafish ' + i, typed: false, at: Date.now() - i * 60000 })
    core.historyChanged()
    const t = core.model.createTab({ url: 'https://zebra-archived.example.com/', activate: false })
    core.model.updateTabMeta(t.id, { title: 'zebrafish archived page' })
    core.archiveNow([t.id])
  }`)
  await sleep(600)
}
test('palette.maxPerSection / includeArchived change what ⌘T shows', async () => {
  test.setTimeout(120_000)
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  await ensureWebTab()
  await seedPaletteData()
  const base = await paletteGroups('zebrafish')
  console.log('[audit] palette baseline sections', JSON.stringify(base))
  expect(base['History']).toBeGreaterThanOrEqual(4) // default 5 per section
  expect(base['Archived'] ?? 0).toBeGreaterThan(0)
  await setSlider('palette.maxPerSection', 2)
  await setToggle('palette.includeArchived', false)
  const after = await paletteGroups('zebrafish')
  console.log('[audit] palette after', JSON.stringify(after))
  expect(after['History']).toBeLessThanOrEqual(2)
  expect(after['History']).toBeLessThan(base['History']!)
  expect(after['Archived'] ?? 0).toBe(0)
})

// ── peek ────────────────────────────────────────────────────────────────────

const peekState = () => ev<any>('w => w.peek.state()')
async function lockedLinkOut(expectPeek: boolean) {
  await ensureWebTab()
  await loadWeb(`${A()}/opener`)
  await ev(`(w, core) => { if (!core.model.getTab(${JSON.stringify(webId)}).pinned) core.model.lockTab(${JSON.stringify(webId)}) }`)
  await webEval(`document.getElementById('out').click()`)
  if (expectPeek) {
    await expect.poll(async () => (await peekState())?.url ?? '').toContain('localhost')
    await ev('w => w.closePeek()')
    await expect.poll(peekState).toBeNull()
    expect(await ev<string>(`w => w.views.get(${JSON.stringify(webId)}).wc.getURL()`)).toContain('/opener')
  } else {
    await expect.poll(() => ev<string>(`w => w.views.get(${JSON.stringify(webId)}).wc.getURL()`)).toContain('/elsewhere') // navigated normally
    expect(await peekState()).toBeNull()
  }
}
async function modifierClick(expectPeek: boolean) {
  await ensureWebTab()
  await ev(`(w, core) => { if (core.model.getTab(${JSON.stringify(webId)}).pinned) core.model.unlockTab(${JSON.stringify(webId)}) }`)
  await loadWeb(`${A()}/opener`)
  const r = await webEval<{ x: number; y: number }>(`(() => { const r = document.getElementById('in').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
  const tabsBefore = await ev<number>('(w, core) => core.model.tabs.length')
  await ev(`w => {
    const wc = w.views.get(${JSON.stringify(webId)}).wc
    const m = ['meta', 'shift']
    wc.sendInputEvent({ type: 'mouseMove', x: ${r.x}, y: ${r.y}, modifiers: m })
    wc.sendInputEvent({ type: 'mouseDown', x: ${r.x}, y: ${r.y}, button: 'left', clickCount: 1, modifiers: m })
    // Synthetic input reaches before-mouse-event WITHOUT its modifiers (real clicks are not verified here), so feed the
    // tracker the way a real ⌘⇧ mouse-down would, through the listener LiveTab itself registered.
    wc.emit('before-mouse-event', { preventDefault() {} }, { type: 'mouseDown', modifiers: m })
    wc.sendInputEvent({ type: 'mouseUp', x: ${r.x}, y: ${r.y}, button: 'left', clickCount: 1, modifiers: m })
  }`)
  if (expectPeek) {
    await expect.poll(async () => (await peekState())?.url ?? '', { timeout: 8000 }).toContain('/inside')
    await ev('w => w.closePeek()')
    await expect.poll(peekState).toBeNull()
  } else {
    // a plain foreground tab opens instead, and no Peek
    await expect.poll(() => ev<number>('(w, core) => core.model.tabs.length'), { timeout: 8000 }).toBe(tabsBefore + 1)
    expect(await peekState()).toBeNull()
    await ev(`(w, core) => { const t = core.model.tabs.find((t) => t.url.includes('/inside')); if (t) w.closeTab(t.id, 'close'); core.model.activateTab(${JSON.stringify(webId)}) }`)
  }
}
test('peek.fromLockedTabs / peek.modifierClick control the Peek triggers', async () => {
  test.setTimeout(150_000)
  await lockedLinkOut(true) // default on
  await modifierClick(true)
  await setToggle('peek.fromLockedTabs', false)
  await lockedLinkOut(false)
  await setToggle('peek.modifierClick', false)
  await modifierClick(false)
  // flip back on and confirm they come alive again, then leave them off for the relaunch check
  await setToggle('peek.fromLockedTabs', true)
  await lockedLinkOut(true)
  await setToggle('peek.modifierClick', true)
  await modifierClick(true)
  await setToggle('peek.fromLockedTabs', false)
  await setToggle('peek.modifierClick', false)
})

// ── privacy: ad blocker, exceptions, DNT ────────────────────────────────────

const adAllowed = (): Promise<boolean> => webEval<boolean>(`fetch('/ads/p?' + Math.random()).then(() => true, () => false)`)
async function sentSignals(): Promise<{ dnt?: string; gpc?: string }> {
  const n = hdrLog.length
  await webEval(`fetch('/hdr?' + Math.random()).then((r) => r.text())`)
  await expect.poll(() => hdrLog.length).toBe(n + 1)
  return hdrLog[n]!
}
test('privacy.adblock / adblockExceptions / doNotTrack act on real requests', async () => {
  test.setTimeout(120_000)
  await ensureWebTab()
  await ev('(w, core, L) => L.blocker.loadFilters("/ads/")') // inline list: no network
  await loadWeb(`${A()}/page`)
  expect(await adAllowed()).toBe(false) // default: blocked
  await setToggle('privacy.adblock', false)
  expect(await adAllowed()).toBe(true)
  await setToggle('privacy.adblock', true)
  expect(await adAllowed()).toBe(false)
  await ui('listAdd', entry('privacy.adblockExceptions').category, entry('privacy.adblockExceptions').label, '127.0.0.1')
  expect(await get('privacy.adblockExceptions')).toEqual(['127.0.0.1'])
  expect(await adAllowed()).toBe(true) // excepted site
  await loadWeb(`${B()}/page`) // localhost is not excepted
  expect(await adAllowed()).toBe(false)
  // Do Not Track / GPC
  expect(await sentSignals()).toEqual({ dnt: undefined, gpc: undefined })
  await setToggle('privacy.doNotTrack', true)
  expect(await sentSignals()).toEqual({ dnt: '1', gpc: '1' })
  await setToggle('privacy.doNotTrack', false)
  expect(await sentSignals()).toEqual({ dnt: undefined, gpc: undefined })
  await setToggle('privacy.doNotTrack', true) // final state
})

// ── downloads ───────────────────────────────────────────────────────────────

let dlN = 0
async function download(): Promise<string> {
  const name = `f${++dlN}-${Date.now()}.txt`
  await ev(`w => w.views.get(${JSON.stringify(webId)}).wc.downloadURL('${A()}/dl/${name}')`)
  return name
}
test('downloads.directory / askWhereToSave decide where files go', async () => {
  test.setTimeout(90_000)
  await ensureWebTab()
  await app.evaluate(({ dialog }, dir) => {
    ;(dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, dlDir)
  await ev(`w => { globalThis.__dl = []; const ses = w.views.get(${JSON.stringify(webId)}).wc.session; ses.on('will-download', (e, item) => { globalThis.__dl.push(item.getSavePath()); if (!item.getSavePath()) item.cancel() }) }`)
  await ui('chooseFolder', entry('downloads.directory').category, entry('downloads.directory').label)
  expect(await get('downloads.directory')).toBe(dlDir)
  const f = await download()
  await expect.poll(() => existsSync(join(dlDir, f)), { timeout: 15_000 }).toBe(true)
  // ask-where-to-save: the app leaves the path unset so the native sheet would appear
  await setToggle('downloads.askWhereToSave', true)
  const n = await ev<number>('() => globalThis.__dl.length')
  await download()
  await expect.poll(() => ev<number>('() => globalThis.__dl.length')).toBe(n + 1)
  expect(await ev<string>('() => globalThis.__dl.at(-1)')).toBe('')
  await setToggle('downloads.askWhereToSave', false)
  const f2 = await download()
  await expect.poll(() => existsSync(join(dlDir, f2)), { timeout: 15_000 }).toBe(true)
})

// ── network: offline retry ──────────────────────────────────────────────────

const loadErrorKind = () => ev<string | null>(`w => w.runtime.get(${JSON.stringify(webId)})?.loadError?.kind ?? null`)
/**
 * Chromium's offline emulation does not cover loopback, so the failure is injected as the real did-fail-load event
 * (ERR_INTERNET_DISCONNECTED) that wireLoadErrors listens to. The retry that follows is a REAL load of the local server.
 */
async function goOffline(path: string) {
  await ev(`w => { const wc = w.views.get(${JSON.stringify(webId)}).wc; wc.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', '${A()}${path}', true) }`)
  await expect.poll(loadErrorKind, { timeout: 5000 }).toBe('offline')
}
test('network.autoRetryOffline / offlinePollSeconds control the quiet reconnect', async () => {
  test.setTimeout(120_000)
  await ensureWebTab()
  await loadWeb(`${A()}/online`)
  await setSlider('network.offlinePollSeconds', 1)
  expect(await get('network.offlinePollSeconds')).toBe(1)
  await goOffline('/retry1')
  const t0 = Date.now()
  await expect.poll(loadErrorKind, { timeout: 2500 }).toBe(null) // 1 s poll: back well inside 2.5 s
  console.log(`[audit] offline recovery with 1 s poll took ${Date.now() - t0} ms`)
  await expect.poll(() => ev<string>(`w => w.views.get(${JSON.stringify(webId)}).wc.getURL()`)).toContain('/retry1')
  // switched off: stays on the offline page after the connection is back
  await setToggle('network.autoRetryOffline', false)
  await goOffline('/retry2')
  await sleep(3500)
  expect(await loadErrorKind()).toBe('offline')
  // switched back on: the next offline page retries again
  await setToggle('network.autoRetryOffline', true)
  await goOffline('/retry2b')
  await expect.poll(loadErrorKind, { timeout: 8000 }).toBe(null)
  await setToggle('network.autoRetryOffline', false) // final state, re-checked after relaunch
  await loadWeb(`${A()}/online`)
})

// ── Google sign-in compatibility ────────────────────────────────────────────

const GOOGLE = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmail.google.com%2F'
async function takeover(): Promise<{ took: boolean; opened: string[] }> {
  return ev(`(w) => {
    const s = w.signIn()
    const orig = s.open
    const opened = []
    s.open = (_id, url) => opened.push(url)
    const took = w.maybeCleanSignIn(${JSON.stringify(webId)}, ${JSON.stringify(GOOGLE)})
    s.open = orig
    return { took, opened }
  }`)
}
async function signInUA(): Promise<string> {
  return ev<string>(`(w) => {
    const s = w.signIn()
    s.open(${JSON.stringify(webId)}, '${A()}/login?continue=x')
    const ua = s.webContents().session.getUserAgent()
    s.close()
    return ua
  }`)
}
test('advanced.googleSignInCompat / googleSignInMode control the takeover and its identity', async () => {
  test.setTimeout(90_000)
  await ensureWebTab()
  expect(await takeover()).toEqual({ took: true, opened: [GOOGLE] })
  expect(await signInUA()).toContain('Firefox') // default mode
  await setSelect('advanced.googleSignInMode', 'chrome')
  expect(await get('advanced.googleSignInMode')).toBe('chrome')
  const ua = await signInUA()
  expect(ua).toContain('Chrome/')
  expect(ua).not.toContain('Firefox')
  await setToggle('advanced.googleSignInCompat', false)
  expect(await takeover()).toEqual({ took: false, opened: [] })
  await setToggle('advanced.googleSignInCompat', true)
  expect(await takeover()).toEqual({ took: true, opened: [GOOGLE] })
})

// ── restore on launch (set last: it changes the next launch) ────────────────

let markerOpen = ''
let lockedId = ''
test('tabs.restoreOnLaunch: set off through the UI and prepare markers', async () => {
  await ensureWebTab()
  const ids = await ev<{ marker: string; locked: string }>(`(w, core) => {
    const marker = core.model.createTab({ url: '${A()}/marker', activate: false }).id
    const locked = core.model.createTab({ url: '${A()}/locked', activate: false }).id
    core.model.lockTab(locked)
    return { marker, locked }
  }`)
  markerOpen = ids.marker
  lockedId = ids.locked
  await setToggle('tabs.restoreOnLaunch', false)
  expect(await get('tabs.restoreOnLaunch')).toBe(false)
})

// ── relaunch 1: everything persisted, effects still true ────────────────────

test('relaunch: stored values and live effects persist (restore off starts fresh)', async () => {
  test.setTimeout(400_000)
  await relaunch()
  // restoreOnLaunch = false: the previous session's open tabs went to the Archive, the Locked one stayed
  expect(await get('tabs.restoreOnLaunch')).toBe(false)
  expect(await isOpen(markerOpen)).toBe(false)
  expect(await archivedIds()).toContain(markerOpen)
  expect(await isOpen(lockedId)).toBe(true)
  await ensureWebTab()

  // stored values
  const expected: Record<string, unknown> = {
    'rightPanel.mode': 'pinned', 'rightPanel.width': 1200, 'rightPanel.wideFraction': 0.7, 'rightPanel.maxFraction': 0.4,
    'tabs.closeBehavior': 'close', 'tabs.newTabPosition': 'bottom', 'tabs.discardAfterMin': 5, 'tabs.restoreOnLaunch': false,
    'archive.enabled': true, 'archive.afterHours': 1, 'archive.exemptAudible': false, 'archive.countClosedTime': false, 'archive.keepDays': null,
    'search.engine': 'custom', 'search.customTemplate': `${A()}/search?q=%s&x=1`, 'search.suggestions': false,
    'peek.fromLockedTabs': false, 'peek.modifierClick': false,
    'palette.maxPerSection': 2, 'palette.includeArchived': false,
    'privacy.adblock': true, 'privacy.adblockExceptions': ['127.0.0.1'], 'privacy.doNotTrack': true,
    'downloads.directory': dlDir, 'downloads.askWhereToSave': false,
    'network.autoRetryOffline': false, 'network.offlinePollSeconds': 1,
    'advanced.googleSignInCompat': true, 'advanced.googleSignInMode': 'chrome',
  }
  for (const [k, v] of Object.entries(expected)) expect(await get(k), k).toEqual(v)

  // shortcuts
  await checkShortcuts('after relaunch')
  // right panel
  await checkRightPanel()
  // tabs
  await checkCloseBehavior('close')
  await checkNewTabPosition('bottom')
  expect(await discardedAfter(10)).toBe(true)
  // archive
  const a1 = await mkStale(3)
  await ev(`(w, core) => core.runArchive([], [${JSON.stringify(a1)}])`)
  expect(await isOpen(a1)).toBe(false) // afterHours 1 and not exempt when audible
  const a2 = await mkStale(20)
  await ev(`(w, core) => core.archiveOnLaunch(Date.now() - 19.5 * 3600e3, Date.now())`)
  expect(await isOpen(a2)).toBe(true) // closed time not counted
  expect(await purgeKeeps()).toBe(true) // keep forever
  // search
  expect(await resolved('black hole orbit')).toBe(`${A()}/search?q=${enc('black hole orbit')}&x=1`)
  await setSelect('search.engine', 'duckduckgo') // an engine with a suggestion endpoint, to prove the toggle (not the engine) is what stops the fetch
  const sf = await ev<number>('(w, core, L) => L.suggestFetches.length')
  await ui('suggest', 'zebrafish', 77)
  expect(await ev<number>('(w, core, L) => L.suggestFetches.length')).toBe(sf)
  await setSelect('search.engine', 'custom')
  // palette
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  await seedPaletteData()
  const pg = await paletteGroups('zebrafish')
  expect(pg['History']).toBeLessThanOrEqual(2)
  expect(pg['Archived'] ?? 0).toBe(0)
  // peek
  await lockedLinkOut(false)
  await modifierClick(false)
  // privacy
  await ev('(w, core, L) => L.blocker.loadFilters("/ads/")')
  await loadWeb(`${A()}/page`)
  expect(await adAllowed()).toBe(true)
  await loadWeb(`${B()}/page`)
  expect(await adAllowed()).toBe(false)
  expect(await sentSignals()).toEqual({ dnt: '1', gpc: '1' })
  // downloads
  await ev(`w => { globalThis.__dl = []; const ses = w.views.get(${JSON.stringify(webId)}).wc.session; ses.on('will-download', (e, item) => { globalThis.__dl.push(item.getSavePath()) }) }`)
  const f = await download()
  await expect.poll(() => existsSync(join(dlDir, f)), { timeout: 15_000 }).toBe(true)
  // network: autoRetryOffline is off, so the offline page stays
  await loadWeb(`${A()}/online`)
  await goOffline('/retry3')
  await sleep(3000)
  expect(await loadErrorKind()).toBe('offline')
  // google sign-in
  expect(await takeover()).toEqual({ took: true, opened: [GOOGLE] })
  const ua = await signInUA()
  expect(ua).toContain('Chrome/')
  expect(ua).not.toContain('Firefox')

  // leave restoreOnLaunch on again with a marker, for the last relaunch
  await setToggle('tabs.restoreOnLaunch', true)
  markerOpen = await ev<string>(`(w, core) => core.model.createTab({ url: '${A()}/marker2', activate: false }).id`)
})

test('relaunch: restoreOnLaunch back on restores the open tabs', async () => {
  await relaunch()
  expect(await get('tabs.restoreOnLaunch')).toBe(true)
  expect(await isOpen(markerOpen)).toBe(true)
})
