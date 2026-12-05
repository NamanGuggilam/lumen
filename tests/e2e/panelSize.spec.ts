import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const page = `data:text/html,${encodeURIComponent('<title>Page</title><body style="height:2000px">page</body>')}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-psize-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Page')
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => { w.win.focus(); w.testCursor = { x: 600, y: 400 } }')
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const W = () => ev<number>('w => w.win.getContentBounds().width')
const frame = () => ev<{ x: number; width: number }>('w => w.panelFrame')
const visible = () => ev<boolean>('w => w.edges.view(w.panelSide).visible')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('the Music panel opens Wide (about half the window), floating over the page', async () => {
  await ev('w => w.panels.select(w.panels.activeId)') // pick Music in the rail
  await ev('w => w.edges.toggle(w.panelSide)') // keyboard peek
  await expect.poll(visible).toBe(true)
  const w = await W()
  await expect.poll(async () => (await frame()).width).toBe(Math.round(w * 0.5))
  // Floating: the page card did not shrink.
  expect(await ev<number>('w => w.contentRect.x + w.contentRect.width')).toBeGreaterThan(w - 40)
})

test('while expanded it never auto-hides, even with the cursor on the page', async () => {
  await ev('w => { w.testCursor = { x: 300, y: 400 } }')
  await ev('w => w.edges.tick()')
  await sleep(600)
  expect(await visible()).toBe(true)
})

test('Expand to Full covers the page area; Esc steps down to Wide, then Mini', async () => {
  await ev('w => w.panels.setSize("full")')
  const content = await ev<{ x: number }>('w => w.contentRect')
  await expect.poll(async () => (await frame()).x).toBe(content.x)
  // Esc in the panel's frame view.
  const esc = `w => { const { webContents } = require('electron'); const wc = webContents.fromId(w.panels.frameWebContentsId()); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }) }`
  await app.evaluate(({ webContents }, id) => {
    const wc = webContents.fromId(id)!
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  }, await ev<number>('w => w.panels.frameWebContentsId()'))
  void esc
  await expect.poll(() => ev<string>('w => w.panels.activeSize()')).toBe('wide')
  // The size is remembered per panel (persisted on the PanelDef).
  expect(await ev<string>('w => w.panels.list()[0].size')).toBe('wide')
})

test('clicking the page dismisses the expansion: the auto-hide panel slides away', async () => {
  await ev(`w => { const wc = w.activeLive().wc; wc.sendInputEvent({ type: 'mouseDown', x: 200, y: 200, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: 200, y: 200, button: 'left', clickCount: 1 }) }`)
  await ev('w => w.edges.tick()')
  await expect.poll(visible, { timeout: 2000 }).toBe(false)
  expect(await ev<string>('w => w.panels.activeSize()')).toBe('wide') // remembered for next time
})

test('drag-resize is capped at 60% of the window (no longer 520px)', async () => {
  await ev('w => w.panels.handleInvoke("panel:resize", { width: 5000 })')
  const w = await W()
  expect(await ev<number>('w => w.edges.view(w.panelSide).width')).toBe(Math.round(w * 0.6))
  expect(await ev<number>('(w, core) => core.settings.rightPanel.width')).toBe(Math.round(w * 0.6))
})

test('"Open as tab" in the panel menu opens the panel page in a new tab', async () => {
  const before = await ev<number>('(w, core) => core.model.tabs.length')
  await ev('w => { const id = w.panels.list()[0].id; w.panels.contextMenu(id).find((i) => i.label === "Open as tab").run() }')
  expect(await ev<number>('(w, core) => core.model.tabs.length')).toBe(before + 1)
  expect(await ev<string>('w => w.activeTab().url')).toContain('spotify.com')
})
