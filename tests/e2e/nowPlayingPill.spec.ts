/**
 * Music in the right panel: what plays is shown at the foot of the icon rail with previous / play-pause / next, and
 * keeps playing when the panel hides. (This replaced the floating Now Playing pill.)
 */
import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

function wav(seconds = 30): Buffer {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(20 * Math.sin((i * 2 * Math.PI * 220) / rate))
  return b
}

let srv: Server
test.afterAll(() => srv?.close())

test('the rail shows what is playing, with previous / play-pause / next that act on the music, also after the panel hid', async () => {
  test.setTimeout(90_000)
  srv = createServer((q, r) => {
    if (q.url === '/a.wav') {
      r.setHeader('content-type', 'audio/wav')
      return r.end(wav())
    }
    r.setHeader('content-type', 'text/html')
    if (q.url === '/detached') return r.end('<title>Web Player</title><script>window.player = new Audio("/a.wav"); player.loop = true</script>')
    r.end('<title>Song Page</title><audio id=a src=/a.wav loop></audio>')
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`
  const app = await launchLumen({ userData: freshUserData('lumen-pill-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  const id = await ev<string>(`(w) => { const d = w.panels.add(${JSON.stringify(url)}, 'Test music'); w.panels.select(d.id); w.testFocused = true; return d.id }`)
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
  const pageJs = (code: string) => ev<string>(`async (w) => { const v = w.panels.views.get(${JSON.stringify(id)}); const wc = v && (v.webContents ?? v.view?.webContents ?? v.wc); return wc ? await wc.executeJavaScript(${JSON.stringify(code)}, true) : 'no view' }`)
  await expect.poll(() => pageJs(`!!document.getElementById('a')`), { timeout: 15_000 }).toBe(true)
  expect(await pageJs(`document.getElementById('a').play().then(() => 'playing', (e) => 'ERR ' + e.message)`)).toBe('playing')
  await expect.poll(() => ev<string>('w => w.media.current()?.playbackState ?? "none"'), { timeout: 10_000 }).toBe('playing')
  const railJs = (code: string) => ev<string>(`async (w) => w.panels.frame.view.webContents.executeJavaScript(${JSON.stringify(code)})`)
  const labels = `JSON.stringify([...document.querySelectorAll('[data-testid="rail-now-playing"] button[aria-label]')].map((b) => b.getAttribute('aria-label')))`
  await expect.poll(() => railJs(labels), { timeout: 10_000 }).toBe(JSON.stringify(['Show Test music', 'Previous track', 'Pause', 'Next track']))
  // The playing site's icon is marked in the rail.
  expect(await railJs(`String(document.querySelector('[data-panel-id="${id}"]').classList.contains('playing'))`)).toBe('true')
  // Leave: the panel slides out (dismiss an expanded size first, as a page click would). The music keeps playing.
  await ev('w => w.onPageMouseDown()')
  await ev(`w => { w.testCursor = { x: 300, y: 300 }; w.edges.tick() }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 5000 }).toBe(false)
  await expect.poll(() => ev<boolean>('w => w.panelShown'), { timeout: 5000 }).toBe(false) // the slide-out finished
  expect(await pageJs(`String(!document.getElementById('a').paused)`)).toBe('true')
  expect(await ev<boolean>('w => !!w.panels.pillView?.view.getVisible()')).toBe(false) // no floating pill any more
  // Hover again: the site that was open is open again, without a click on its icon.
  await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 5000 }).toBe(true)
  await expect.poll(() => ev<boolean>('w => w.panels.isOpen')).toBe(true)
  await expect.poll(async () => (await ev<{ width: number }>('w => w.panels.frame.view.getBounds()')).width, { timeout: 5000 }).toBeGreaterThan(52)
  expect(await ev<boolean>('w => !!w.panels.views.get(w.panels.activeId)?.view.getVisible()')).toBe(true)
  // Close it to the rail alone (what a click on its icon does): the controls are still there.
  await ev('w => { w.panels.close(); return 1 }')
  await expect.poll(async () => (await ev<{ width: number }>('w => w.panels.frame.view.getBounds()')).width, { timeout: 5000 }).toBe(52)
  await expect.poll(() => railJs(labels), { timeout: 10_000 }).toBe(JSON.stringify(['Show Test music', 'Previous track', 'Pause', 'Next track']))
  // Previous restarts the track (no site buttons for a plain page).
  await pageJs(`document.getElementById('a').currentTime = 5; 1`)
  await railJs(`document.querySelector('[data-testid="rail-now-playing"] [aria-label="Previous track"]').click(); 1`)
  await expect.poll(async () => Number(await pageJs(`document.getElementById('a').currentTime`)), { timeout: 5000 }).toBeLessThan(2)
  // Pause from the rail: the hidden page pauses, and the button offers Play.
  await railJs(`document.querySelector('[data-testid="rail-now-playing"] [aria-label="Pause"]').click(); 1`)
  await expect.poll(() => pageJs(`String(document.getElementById('a').paused)`), { timeout: 5000 }).toBe('true')
  await expect.poll(() => railJs(`String(!!document.querySelector('[data-testid="rail-now-playing"] [aria-label="Play"]'))`), { timeout: 5000 }).toBe('true')
  // The artwork opens the site that is playing.
  await railJs(`document.querySelector('[data-testid="rail-now-playing"] .pn-np-art').click(); 1`)
  await expect.poll(() => ev<boolean>('w => w.panels.isOpen')).toBe(true)
  expect(await ev<string>('w => w.panels.activeId')).toBe(id)
  await app.close()
})

test('a Spotify-style player (an Audio() element not in the page, no media session state) still gets the rail controls', async () => {
  test.setTimeout(90_000)
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/detached`
  const app = await launchLumen({ userData: freshUserData('lumen-pill2-') })
  const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
  const id = await ev<string>(`(w) => { const d = w.panels.add(${JSON.stringify(url)}, 'Web Player'); w.panels.select(d.id); w.testFocused = true; return d.id }`)
  const W = await ev<number>('w => w.win.getContentBounds().width')
  await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
  const pageJs = (code: string) => ev<string>(`async (w) => { const v = w.panels.views.get(${JSON.stringify(id)}); const wc = v && (v.webContents ?? v.view?.webContents ?? v.wc); return wc ? await wc.executeJavaScript(${JSON.stringify(code)}, true) : 'no view' }`)
  await expect.poll(() => pageJs(`typeof window.player`), { timeout: 15_000 }).toBe('object')
  expect(await pageJs(`player.play().then(() => 'playing', (e) => 'ERR ' + e.message)`)).toBe('playing')
  // The preload can't see a detached element; Chromium's audible state fills in.
  await expect.poll(() => ev<string>('w => w.media.current()?.playbackState ?? "none"'), { timeout: 10_000 }).toBe('playing')
  await expect.poll(() => ev<string>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("document.querySelector('[data-testid=rail-now-playing]')?.getAttribute('data-playing') ?? 'none'")`), { timeout: 8000 }).toBe('true')
  await app.close()
})

test('a TAB playing audio never shows in the rail (it is for the right panel only)', async () => {
  test.setTimeout(60_000)
  const s = createServer((q, r) => {
    if (q.url === '/a.wav') return void r.setHeader('content-type', 'audio/wav').end(wav())
    r.setHeader('content-type', 'text/html').end('<title>Tab Song</title><audio id=a src=/a.wav loop></audio>')
  })
  await new Promise<void>((res) => s.listen(0, '127.0.0.1', res))
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/`
  const app = await launchLumen({ userData: freshUserData('lumen-pilltab-'), startUrl: url })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, x) => new Function('w', 'core', `return (${x})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Tab Song')
    expect(await ev<string>(`w => w.activeLive().wc.executeJavaScript("document.getElementById('a').play().then(() => 'playing', (e) => 'ERR ' + e.message)", true)`)).toBe('playing')
    await expect.poll(() => ev<string>('w => w.media.current()?.source.kind ?? "none"'), { timeout: 10_000 }).toBe('tab')
    await ev('w => { w.layout(); return 1 }')
    await new Promise((r) => setTimeout(r, 500))
    expect(await ev<boolean>('w => !!w.panels.pillView?.view.getVisible()')).toBe(false)
    // Nor do the rail's controls: reveal the rail and look.
    const W = await ev<number>('w => w.win.getContentBounds().width')
    await ev(`w => { w.testFocused = true; w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible'), { timeout: 5000 }).toBe(true)
    await expect.poll(() => ev<number>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("document.querySelectorAll('[data-testid=panel-rail] .pn-tab').length")`), { timeout: 8000 }).toBeGreaterThan(0)
    expect(await ev<boolean>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("!!document.querySelector('[data-testid=rail-now-playing]')")`)).toBe(false)
  } finally {
    await app.close()
    s.close()
  }
})
