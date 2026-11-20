/** A right-panel site never stays dead: it reloads when its renderer crashes, and a failed load is retried. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('a right-panel site comes back after its renderer crashes and after a failed load', async () => {
  let loads = 0
  let refuse = 0
  const srv = createServer((q, r) => {
    if (q.url !== '/site') return void r.end('<title>Tab</title>tab')
    if (refuse > 0) {
      refuse--
      return void q.socket.destroy() // connection reset: a failed main-frame load
    }
    loads++
    r.setHeader('content-type', 'text/html')
    r.end(`<title>Site</title><p id=n>${loads}</p>`)
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-panelrecover-'), startUrl: `${base}/tab` })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const id = await ev<string>(`w => { const d = w.panels.add(${JSON.stringify(base + '/site')}, 'Site'); w.panels.select(d.id); w.testFocused = true; return d.id }`)
    const W = await ev<number>('w => w.win.getContentBounds().width')
    await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(1)
    const page = `w.panels.views.get(${JSON.stringify(id)}).view.webContents`
    await expect.poll(() => ev<string>(`w => ${page}.executeJavaScript('document.title')`), { timeout: 10_000 }).toBe('Site')
    // 1. Renderer crash: the page reloads by itself.
    await ev(`w => { ${page}.forcefullyCrashRenderer(); return 1 }`)
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(2)
    await expect.poll(() => ev<string>(`w => ${page}.executeJavaScript('document.title')`), { timeout: 10_000 }).toBe('Site')
    // 2. A failed load (connection reset) is retried.
    refuse = 2 // Chromium itself retries a reset connection once; the second failure reaches did-fail-load
    await ev(`w => { ${page}.reload(); return 1 }`)
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(3)
    expect(refuse).toBe(0)
  } finally {
    await app.close()
    srv.close()
  }
})
