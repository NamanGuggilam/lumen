/**
 * Split view: dragging a sidebar tab onto the page edge splits it, gutters resize through the real UI
 * (window-drag regions must not swallow them), and up to 8 tabs wrap into a two-row grid.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication

const page = (n: string) => `data:text/html,<title>${n}</title>${n}`
const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const invoke = (channel: string, payload?: unknown) =>
  chrome(`window.browserAPI.invoke(${JSON.stringify(channel)}${payload === undefined ? '' : ', ' + JSON.stringify(payload)}).then(() => 1)`)
const split = () => ev<{ tabIds: string[]; sizes: number[]; rowSize?: number } | null>('w => w.split')
const panes = () => ev<{ id: string; index: number; row: number; rect: { x: number; y: number; width: number; height: number } }[]>('w => w.paneLayout()')
const tabs = () => ev<{ id: string; title: string }[]>('(w, core) => core.model.openTabs.filter((t) => t.spaceId === core.model.activeSpaceId).map((t) => ({ id: t.id, title: t.title }))')
/** Real input through the chrome view: press, move in steps, release (globalX/Y feed screenX/Y). */
const drag = (from: { x: number; y: number }, to: { x: number; y: number }) =>
  ev(`async (w) => {
    const wc = w.chrome.webContents
    const b = w.win.getContentBounds()
    const at = (x, y) => ({ x: Math.round(x), y: Math.round(y), globalX: Math.round(b.x + x), globalY: Math.round(b.y + y) })
    const f = ${JSON.stringify(from)}, t = ${JSON.stringify(to)}
    wc.sendInputEvent({ type: 'mouseMove', ...at(f.x, f.y) })
    wc.sendInputEvent({ type: 'mouseDown', ...at(f.x, f.y), button: 'left', clickCount: 1 })
    for (let i = 1; i <= 12; i++) {
      await new Promise((r) => setTimeout(r, 20))
      wc.sendInputEvent({ type: 'mouseMove', ...at(f.x + ((t.x - f.x) * i) / 12, f.y + ((t.y - f.y) * i) / 12), button: 'left', modifiers: ['leftButtonDown'] })
    }
    await new Promise((r) => setTimeout(r, 60))
    wc.sendInputEvent({ type: 'mouseUp', ...at(t.x, t.y), button: 'left', clickCount: 1 })
    await new Promise((r) => setTimeout(r, 60))
  }`)

test.beforeAll(async () => {
  app = await launchLumen({ userData: freshUserData('lumen-split-'), startUrl: page('T0') })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev(`w => w.win.setBounds({ x: 40, y: 40, width: 1500, height: 900 })`)
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
  for (let i = 1; i < 9; i++) await invoke('tab:create', { url: page('T' + i), activate: false })
  await expect.poll(async () => (await tabs()).length).toBe(9)
  const first = (await tabs()).find((t) => t.title === 'T0') ?? (await tabs())[0]!
  await invoke('tab:activate', { tabId: first.id })
})
test.afterAll(async () => {
  await app?.close()
})

test('dragging a sidebar tab onto the right edge of the page splits it', async () => {
  const active = await ev<string>('(w, core) => core.model.activeTabId')
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="tab-row"]').length`)).toBeGreaterThan(1)
  const row = await chrome<{ x: number; y: number; id: string }>(`(() => {
    const r = [...document.querySelectorAll('[data-testid="tab-row"]')].find((el) => el.dataset.dndRow !== ${JSON.stringify(active)})
    const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, id: r.dataset.dndRow } })()`)
  const content = await ev<{ x: number; y: number; width: number; height: number }>('w => w.contentRect')
  await drag(row, { x: content.x + content.width - 40, y: content.y + content.height / 2 })
  await expect.poll(async () => (await split())?.tabIds).toEqual([active, row.id])
})

test('the gutter resizes the panes through the real UI', async () => {
  const before = await panes()
  expect(before).toHaveLength(2)
  const gx = before[0]!.rect.x + before[0]!.rect.width + 4
  const gy = before[0]!.rect.y + before[0]!.rect.height / 2
  // The gutter is the hit target (not the window-drag region around it).
  // Synthetic input skips macOS's drag-region hit test, so check the region itself.
  expect(await chrome<string>(`(() => { const el = document.elementFromPoint(${gx}, ${gy})?.closest('.split-gutter'); return el ? getComputedStyle(el).getPropertyValue('-webkit-app-region') : 'missing' })()`)).toBe('no-drag')
  await drag({ x: gx, y: gy }, { x: gx - 150, y: gy })
  await expect.poll(async () => (await panes())[0]!.rect.width).toBeLessThan(before[0]!.rect.width - 100)
})

test('up to 8 tabs wrap into two rows; the row gutter resizes; a ninth is refused', async () => {
  const all = await tabs()
  const active = await ev<string>('(w, core) => core.model.activeTabId')
  for (const t of all) {
    if ((await split())!.tabIds.length >= 8) break
    if (!(await split())!.tabIds.includes(t.id)) await ev(`w => w.openSplit(${JSON.stringify(active)}, ${JSON.stringify(t.id)}, 'right')`)
  }
  expect((await split())!.tabIds).toHaveLength(8)
  const placed = await panes()
  expect(placed).toHaveLength(8)
  expect(placed.filter((p) => p.row === 0)).toHaveLength(4)
  expect(placed.filter((p) => p.row === 1)).toHaveLength(4)
  await expect.poll(() => chrome<number>(`document.querySelectorAll('.split-gutter[data-axis="row"]').length`)).toBe(1)
  expect(await chrome<number>(`document.querySelectorAll('.split-gutter[data-axis="col"]').length`)).toBe(6)

  const top = placed.find((p) => p.row === 0)!.rect
  const g = await chrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('.split-gutter[data-axis="row"]').getBoundingClientRect(); return { x: r.left + 200, y: r.top + r.height / 2 } })()`)
  await drag(g, { x: g.x, y: g.y + 120 })
  await expect.poll(async () => (await panes()).find((p) => p.row === 0)!.rect.height).toBeGreaterThan(top.height + 80)

  const inSplit = (await split())!.tabIds
  const extra = (await tabs()).find((t) => !inSplit.includes(t.id))!
  await ev(`w => w.openSplit(${JSON.stringify(active)}, ${JSON.stringify(extra.id)}, 'right')`)
  expect((await split())!.tabIds).toHaveLength(8)
})
