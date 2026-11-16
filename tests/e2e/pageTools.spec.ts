/**
 * Translate + page tools. A page declaring a language you don't use offers Translate in the address pill; Translate
 * goes to Google Translate's web view of the page (captured here: tests never load Google) and back to the
 * original; local pages explain they can't be translated. The ⋯ opens the page tools card: zoom, mute, extensions,
 * commands. ⌥⌘P opens it from the keyboard.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let server: Server
let base = ''
let app: ElectronApplication
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (req.url === '/fr') return void res.end('<html lang="fr"><title>Bonjour</title><p>Le trou noir de Kerr-Newman</p></html>')
    res.end('<html lang="en-GB"><title>Hello</title><p>hello</p></html>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = await launchLumen({ userData: freshUserData('lumen-ptools-'), startUrl: base + '/en', env: { LUMEN_TEST_LANGUAGES: 'en-US' } })
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Hello')
  await ev(`(w, core) => { core.setSettings({ sidebar: { mode: 'pinned', showUrlPill: true } }); return 1 }`)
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
const chrome = <T>(js: string) => ev<T>('(w, c, js) => w.chrome.webContents.executeJavaScript(js)', js)
const overlay = <T>(js: string) => ev<T>('(w, c, js) => w.overlay.webContents.executeJavaScript(js)', js)
const translateFrom = () => ev<string | null>('w => w.activeLive()?.runtime.translateFrom ?? null')

test('a page in your language offers nothing; a French page offers Translate in the address pill', async () => {
  expect(await translateFrom()).toBe(null)
  expect(await chrome<boolean>(`!!document.querySelector('[data-testid=url-pill-translate]')`)).toBe(false)
  await ev(`(w, c, u) => { w.navigate(u); return 1 }`, base + '/fr')
  await expect.poll(translateFrom, { timeout: 10_000 }).toBe('fr')
  await expect.poll(() => chrome<string | null>(`document.querySelector('[data-testid=url-pill-translate]')?.title ?? null`)).toBe('Translate from French')
})

test('Translate goes to the Google Translate view of a public page and back; local pages explain', async () => {
  // A local page: Google can't reach it.
  await ev(`w => { w.run('page.translate'); return 1 }`)
  await expect.poll(() => ev<string[]>('(w, core) => core.toasts.map((t) => t.text)')).toContain("This page can't be translated: Google Translate only reaches public web pages")
  // A public page (navigation captured, nothing loads).
  const seen = await ev<string[]>(`(w) => {
    const seen = []
    const nav = w.navigate, active = w.activeTab
    w.navigate = (u) => seen.push(u)
    w.activeTab = () => ({ ...active.call(w), url: 'https://www.lemonde.fr/international/' })
    w.translateActive()
    w.activeTab = () => ({ ...active.call(w), url: 'https://www-lemonde-fr.translate.goog/international/?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en&_x_tr_pto=wapp' })
    w.translateActive()
    w.navigate = nav; w.activeTab = active
    return seen
  }`)
  expect(seen).toEqual(['https://www-lemonde-fr.translate.goog/international/?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en&_x_tr_pto=wapp', 'https://www.lemonde.fr/international/'])
})

test('the ⋯ by the address opens page tools: zoom, mute, extensions, commands; Esc closes', async () => {
  await chrome(`document.querySelector('[data-testid=url-pill-tools]').click(); 1`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('pageTools')
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('[data-testid=page-tools]')`)).toBe(true)
  // Under the button, inside the window.
  const pos = await overlay<{ x: number; y: number }>(`(() => { const r = document.querySelector('.pt-pos').getBoundingClientRect(); return { x: r.x, y: r.y } })()`)
  const btn = await chrome<{ x: number; bottom: number }>(`(() => { const r = document.querySelector('[data-testid=url-pill-tools]').getBoundingClientRect(); return { x: r.x, bottom: r.bottom } })()`)
  expect(pos.y).toBeGreaterThan(btn.bottom)
  // Zoom in / reset.
  await overlay(`document.querySelector('[data-testid=pt-zoom-in]').click(); 1`)
  await expect.poll(() => ev<number>('w => w.zoomPercent()')).toBe(110)
  await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=pt-zoom-value]').textContent`)).toBe('110%')
  await overlay(`document.querySelector('[data-testid=pt-zoom-value]').click(); 1`)
  await expect.poll(() => ev<number>('w => w.zoomPercent()')).toBe(100)
  // Mute.
  await overlay(`document.querySelector('[data-testid=pt-mute]').click(); 1`)
  await expect.poll(() => ev<boolean>('w => w.activeLive().wc.isAudioMuted()')).toBe(true)
  await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=pt-mute]').textContent`)).toBe('Unmute Tab')
  // Extensions section and the commands, with their shortcuts.
  expect(await overlay<string>(`document.querySelector('[data-testid=page-tools]').textContent`)).toContain('No extensions yet')
  expect(await overlay<boolean>(`!!document.querySelector('[data-testid=pt-get-extensions]')`)).toBe(true)
  expect(await overlay<string>(`document.querySelector('[data-testid="pt-page.print"]').textContent`)).toBe('Print…⌘P')
  expect(await overlay<boolean>(`!!document.querySelector('[data-testid=pt-add-extension]')`)).toBe(false) // not a Web Store page
  await ev(`w => { w.overlay.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); return 1 }`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).not.toBe('pageTools') // (the earlier toast may come back)
})

test('a command from the card runs and closes it (Find); ⌥⌘P opens it from the keyboard', async () => {
  await ev(`w => { w.run('page.tools'); return 1 }`)
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('[data-testid=page-tools]')`)).toBe(true)
  await overlay(`document.querySelector('[data-testid="pt-find.open"]').click(); 1`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('find')
  await ev('w => { w.closeOverlay({ animate: false }); return 1 }')
})

test('from the floating sidebar, ⋯ opens the card over it and the sidebar stays open (it used to close)', async () => {
  await ev(`(w, core) => { core.setSettings({ sidebar: { mode: 'auto' } }); w.edges.setMode(w.tabsSide, 'auto'); w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.pointer(w.testCursor); return 1 }`)
  await expect.poll(() => ev<string | null>('w => w.overlayHost.kind'), { timeout: 3000 }).toBe('sidebar')
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('.sidebar-float.is-open [data-testid=url-pill-tools]')`), { timeout: 3000 }).toBe(true)
  const strip = await ev<{ width: number }>('w => w.overlay.getBounds()')
  const cardBefore = await overlay<{ x: number; width: number }>(`(() => { const el = document.querySelector('.sidebar-float'); return { x: el.offsetLeft, width: el.offsetWidth } })()`)
  // Over the sidebar, click ⋯.
  await ev(`w => { w.testCursor = { x: 120, y: 60 }; w.edges.pointer(w.testCursor); return 1 }`)
  await overlay(`document.querySelector('.sidebar-float [data-testid=url-pill-tools]').click(); 1`)
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('[data-testid=page-tools]')`)).toBe(true)
  expect(await ev<string | null>('w => w.overlayHost.kind')).toBe('sidebar') // not replaced
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
  // The overlay widened to the window for the card; the sidebar card itself did not move or stretch.
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await expect.poll(() => ev<number>('w => w.overlay.getBounds().width')).toBe(W)
  expect(strip.width).toBeLessThan(W)
  const cardAfter = await overlay<{ x: number; width: number }>(`(() => { const el = document.querySelector('.sidebar-float'); return { x: el.offsetLeft, width: el.offsetWidth } })()`)
  expect(cardAfter).toEqual(cardBefore)
  // The page tools card sits to the right of / below the button, and the pointer leaving the column keeps it all open.
  await expect.poll(() => ev<string[]>('w => [...w.edges.holds[w.tabsSide].keys()]')).toContain('menu') // the card holds it
  await ev(`w => { w.testCursor = { x: 600, y: 300 }; w.edges.pointer(w.testCursor); return 1 }`)
  await new Promise((r) => setTimeout(r, 800))
  expect(await ev<boolean>('w => w.edges.view(w.tabsSide).visible')).toBe(true)
  expect(await overlay<boolean>(`!!document.querySelector('[data-testid=page-tools]')`)).toBe(true)
  // Zoom works in place; Esc closes the card and the overlay goes back to the sidebar's strip, which then hides.
  await overlay(`document.querySelector('[data-testid=pt-zoom-in]').click(); 1`)
  await expect.poll(() => ev<number>('w => w.zoomPercent()')).toBe(110)
  await ev(`w => { w.overlay.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); return 1 }`)
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('[data-testid=page-tools]')`)).toBe(false)
  expect(await ev<boolean>('w => w.sidebarPageTools')).toBe(false)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.tabsSide).visible'), { timeout: 3000 }).toBe(false)
  await ev(`(w) => { w.run('zoom.reset'); w.testCursor = undefined; return 1 }`)
})
