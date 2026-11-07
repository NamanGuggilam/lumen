/**
 * Read Later: ⇧⌘D (command tab.readLater) or the tab menu saves the page; the right panel's built-in Read Later
 * panel lists it; clicking opens it in a new tab; x removes it. Private Spaces are never saved.
 */
import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<title>Article ${req.url}</title>body`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server?.close())

test('save, list in the right panel, open, remove; survives a restart', async () => {
  const userData = freshUserData('lumen-readlater-')
  let app = await launchLumen({ userData, startUrl: base + '/kerr' })
  const ev = <T>(src: string) =>
    app.evaluate((_e, s) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
    }, src) as Promise<T>
  const panel = <T>(js: string) =>
    app.evaluate(({ webContents }, src) => {
      const id = (globalThis as any).__lumen.focused().panels.frameWebContentsId()
      return webContents.fromId(id)!.executeJavaScript(src)
    }, js) as Promise<T>
  try {
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Article /kerr')
    await ev(`w => { w.run('tab.readLater'); return 1 }`)
    await expect.poll(() => ev<number>('(w, core) => core.readLater.length')).toBe(1)
    expect(await ev<string>('(w, core) => core.readLater[0].title')).toBe('Article /kerr')
    expect(await ev<string[]>('(w, core) => core.toasts.map((t) => t.text)')).toContain('Saved to Read Later')

    // The panel lists it.
    await ev(`w => { if (!w.edges.view(w.panelSide).visible) w.edges.toggle(w.panelSide); w.panels.selectReadLater(); return 1 }`)
    await expect.poll(() => panel<string[]>(`[...document.querySelectorAll('[data-testid="read-later-item"] .rl-title')].map((e) => e.textContent)`).catch(() => [])).toEqual(['Article /kerr'])

    // Click opens a new tab with it (at the bottom of the list).
    const before = await ev<number>('(w, core) => core.model.openTabs.length')
    await panel(`document.querySelector('[data-testid="read-later-item"] .rl-open').click(); 1`)
    await expect.poll(() => ev<number>('(w, core) => core.model.openTabs.length')).toBe(before + 1)
    expect(await ev<string>('(w, core) => core.model.getTab(core.model.activeTabId).url')).toBe(base + '/kerr')
  } finally {
    await app.close()
  }
  // Persisted.
  app = await launchLumen({ userData, startUrl: base + '/other' })
  try {
    await expect.poll(() => ev<number>('(w, core) => core.readLater.length')).toBe(1)
    const id = await ev<string>('(w, core) => core.readLater[0].id')
    await ev(`w => w.panels.handleInvoke('panel:readLaterRemove', { id: ${JSON.stringify(id)} })`)
    expect(await ev<number>('(w, core) => core.readLater.length')).toBe(0)
  } finally {
    await app.close()
  }
})
