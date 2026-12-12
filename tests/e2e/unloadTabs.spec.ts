/**
 * Free Memory (command tabs.unloadOthers): by hand only. Pages that are not on screen are unloaded; the tabs stay
 * and load again when opened. The page you are on is never unloaded.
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
    res.end(`<title>Page ${req.url}</title>body`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server?.close())

test('other tabs are unloaded and come back when opened; the current page stays', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-unload-'), startUrl: base + '/one' })
  const ev = <T>(src: string) =>
    app.evaluate((_e, s) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
    }, src) as Promise<T>
  try {
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Page /one')
    const first = await ev<string>('(w, core) => core.model.activeTabId')
    await ev(`(w, core) => { core.model.createTab({ url: '${base}/two', activate: true }); return 1 }`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Page /two')
    await expect.poll(() => ev<number>('w => w.views.liveIds().length')).toBe(2)

    expect(await ev<number>('w => w.unloadOtherTabs()')).toBe(1)
    await expect.poll(() => ev<number>('w => w.views.liveIds().length')).toBe(1)
    expect(await ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Page /two')
    expect(await ev<number>('(w, core) => core.model.openTabs.length')).toBe(2)

    // Opening the unloaded tab loads it again.
    await ev(`(w, core) => { core.model.activateTab('${first}'); return 1 }`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Page /one')
    expect(await ev<number>('w => w.unloadOtherTabs()')).toBe(1)
  } finally {
    await app.close()
  }
})
