/** Right-panel sites reload: the strip's reload button, the right-click "Reload", and ⌘R while the panel page has focus (the tab is left alone). */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('a right-panel site reloads from the strip button, its menu, and ⌘R when focused', async () => {
  let loads = 0
  const srv = createServer((q, r) => {
    if (q.url === '/site') loads++
    r.setHeader('content-type', 'text/html')
    r.end(q.url === '/site' ? `<title>Site</title><p id=n>${loads}</p>` : '<title>Tab</title>tab')
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-panelreload-'), startUrl: `${base}/tab` })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const id = await ev<string>(`w => { const d = w.panels.add(${JSON.stringify(base + '/site')}, 'Site'); w.panels.select(d.id); w.testFocused = true; return d.id }`)
    const W = await ev<number>('w => w.win.getContentBounds().width')
    await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    await expect.poll(() => loads, { timeout: 15_000 }).toBe(1)
    const tabReloads = await ev<number>(`w => { w.__tabLoads = 0; w.activeLive().wc.on('did-start-navigation', () => w.__tabLoads++); return 0 }`)
    const frameJs = <T>(js: string) => ev<T>(`w => w.panels.frame.view.webContents.executeJavaScript(${JSON.stringify(js)})`)
    // 1. The strip's reload button.
    await expect.poll(() => frameJs<boolean>(`!!document.querySelector('[data-testid="panel-reload"]')`), { timeout: 10_000 }).toBe(true)
    expect(await frameJs<string>(`document.querySelector('[data-testid="panel-reload"]').getAttribute('aria-label')`)).toBe('Reload Site')
    await frameJs(`document.querySelector('[data-testid="panel-reload"]').click(); 1`)
    await expect.poll(() => loads, { timeout: 10_000 }).toBe(2)
    // 2. Right-click menu.
    await ev(`w => { w.panels.contextMenu(${JSON.stringify(id)}).find((i) => i.label === 'Reload').run(); return 1 }`)
    await expect.poll(() => loads, { timeout: 10_000 }).toBe(3)
    // 3. ⌘R with the panel page focused reloads the panel, not the tab.
    // (A test window can't take real key focus while the owner works elsewhere: report the panel page as focused.)
    await app.evaluate(({ webContents }, pid) => {
      const w = (globalThis as any).__lumen.focused()
      const pageWc = w.panels.views.get(pid).view.webContents
      const orig = webContents.getFocusedWebContents
      webContents.getFocusedWebContents = () => pageWc
      try {
        w.run('nav.reload')
      } finally {
        webContents.getFocusedWebContents = orig
      }
    }, id)
    await expect.poll(() => loads, { timeout: 10_000 }).toBe(4)
    expect(await ev<number>('w => w.__tabLoads')).toBe(tabReloads)
  } finally {
    await app.close()
    srv.close()
  }
})
