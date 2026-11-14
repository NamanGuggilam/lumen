/**
 * The browser basics: a real right-click menu on pages (links, images, selection, text fields, the page itself),
 * View Page Source, fullscreen video filling the window, and removing a right-panel site with Undo.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let server: Server
let base = ''
let app: ElectronApplication
const PAGE = `<title>Basics</title><body style="margin:0;font:16px sans-serif">
<a id=l href="/other" style="position:absolute;left:20px;top:20px">a link</a>
<p id=t style="position:absolute;left:20px;top:80px">selectable words here</p>
<input id=i style="position:absolute;left:20px;top:140px;width:200px" value="">
<div id=v style="position:absolute;left:20px;top:200px;width:160px;height:90px;background:#345"></div>
</body>`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url === '/other' ? '<title>Other</title>other' : PAGE)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = await launchLumen({ userData: freshUserData('lumen-basics-'), startUrl: base + '/' })
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Basics')
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})
const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate((_e, a) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
  }, { src, arg }) as Promise<T>
/** Run in the page as if from a click (fullscreen needs a user gesture). */
const page = <T>(js: string) => ev<T>(`(w, c, js) => w.activeLive().wc.executeJavaScript(js, true)`, js)
/** Right-click at page coordinates (real input: Chromium fires context-menu), then read the menu's labels. */
async function rightClick(x: number, y: number): Promise<string[]> {
  await ev(`(w, c, p) => { const wc = w.activeLive().wc; wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'right', clickCount: 1 }); return 1 }`, { x, y })
  await expect.poll(() => ev<boolean>('w => !!w.testMenu'), { timeout: 3000 }).toBe(true)
  return ev<string[]>('w => w.testMenu.items.map((i) => i.separator ? "—" : i.label)')
}
const pick = (label: string) => ev(`(w, c, l) => { const i = w.testMenu.items.findIndex((x) => x.label === l); w.testMenu.pick([i]); return i }`, label)

test('right-click on the page: Back / Reload / Save Page As / Print / View Page Source / Inspect', async () => {
  const l = await rightClick(400, 400)
  expect(l).toEqual(expect.arrayContaining(['Back', 'Forward', 'Reload', 'Save Page As…', 'Print…', 'View Page Source', 'Inspect']))
  await pick('View Page Source')
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getURL() ?? ""')).toBe(`view-source:${base}/`)
  await expect.poll(() => ev<string>('w => w.activeLive().wc.executeJavaScript("document.body.innerText")')).toContain('selectable words here')
  await ev('(w, core) => { core.model.closeTab(core.model.activeTabId); return 1 }')
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Basics')
})

test('right-click a link: Open Link in New Tab opens it (in the background), Copy Link Address copies it', async () => {
  const l = await rightClick(30, 26)
  expect(l.slice(0, 5)).toEqual(['Open Link in New Tab', 'Open Link in Split View', 'Open Link in Incognito Tab', '—', 'Download Linked File'])
  await pick('Open Link in New Tab')
  await expect.poll(() => ev<string[]>('(w, core) => core.model.openTabs.map((t) => t.url)')).toContain(`${base}/other`)
  expect(await ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Basics') // background, as in Chrome
  await rightClick(30, 26)
  await pick('Copy Link Address')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${base}/other`)
})

test('right-click a selection: Copy and "Search Google for …"', async () => {
  await page(`(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('t')); getSelection().removeAllRanges(); getSelection().addRange(r); return 1 })()`)
  const l = await rightClick(40, 104) // the <p> has its 16px default margin: the text sits at ~96-114
  expect(l[0]).toBe('Copy')
  expect(l).toContain('Search Google for “selectable words here”')
  await ev('w => { w.testMenu.pick(null); return 1 }') // dismissed: nothing happens
})

test('right-click in a text field: Undo / Cut / Copy / Paste / Paste and Match Style / Select All', async () => {
  await page(`document.getElementById('i').focus(); 1`)
  const l = await rightClick(60, 150)
  expect(l).toEqual(expect.arrayContaining(['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Paste and Match Style', 'Select All']))
  expect(l).not.toContain('Reload')
  await ev('w => { w.testMenu.pick(null); return 1 }')
})

test('fullscreen video fills the whole window, above the sidebar and panel; leaving restores the card', async () => {
  const card = await ev<{ x: number; y: number; width: number }>('w => w.activeLive().view.getBounds()')
  await page(`document.getElementById('v').requestFullscreen().then(() => 'ok')`)
  await expect.poll(() => ev<boolean>('w => w.htmlFullscreenTab !== null'), { timeout: 5000 }).toBe(true)
  await expect
    .poll(async () => {
      const r = await ev<{ b: { x: number; y: number; width: number; height: number }; w: { width: number; height: number } }>('w => ({ b: w.activeLive().view.getBounds(), w: w.win.getContentBounds() })')
      return r.b.x === 0 && r.b.y === 0 && r.b.width === r.w.width && r.b.height === r.w.height
    }, { timeout: 5000 })
    .toBe(true)
  expect(await ev<boolean>('w => w.windowButtonsShown')).toBe(false)
  // macOS ignores leaving fullscreen while its enter animation still runs: wait for it to settle.
  await expect.poll(() => ev<boolean>('w => w.win.isFullScreen()'), { timeout: 5000 }).toBe(true)
  await new Promise((r) => setTimeout(r, 1500))
  await page(`document.exitFullscreen().then(() => 'ok')`)
  await expect.poll(() => ev<boolean>('w => w.htmlFullscreenTab === null'), { timeout: 5000 }).toBe(true)
  await expect.poll(() => ev<{ x: number; y: number }>('w => w.activeLive().view.getBounds()'), { timeout: 5000 }).toMatchObject({ x: card.x, y: card.y })
})

test('removing a right-panel site shows "Removed …" with Undo, which puts it back', async () => {
  await ev(`(w) => { w.panels.add('${'https://news.example.test/'}', 'News'); return 1 }`)
  const id = await ev<string>(`w => w.panels.list().find((d) => d.title === 'News').id`)
  // The strip's hover remove button sends panel:remove.
  await ev(`(w, c, id) => { w.panels.remove(id); return 1 }`, id)
  expect(await ev<string[]>('w => w.panels.list().map((d) => d.title)')).not.toContain('News')
  const toast = await ev<{ kind: string; text: string; panelId: string }>('(w, core) => core.toasts.find((t) => t.kind === "panelRemoved")')
  expect(toast).toMatchObject({ text: 'Removed “News” from the panel', panelId: id })
  await ev(`(w, c, id) => { w.restorePanel(id); return 1 }`, id)
  expect(await ev<string[]>('w => w.panels.list().map((d) => d.title)')).toContain('News')
})
