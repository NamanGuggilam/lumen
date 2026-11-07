/**
 * Owner: "any link I open from another page (myapps.microsoft.com → Blackboard) should be in the folder and below
 * the page that opened it". A normal click on a target=_blank link opens the new page as the opener's subpage,
 * right below it (so inside its folder); from a subpage it lands just after it under the same parent.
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
    const name = (req.url ?? '/').slice(1) || 'apps'
    const next = name === 'apps' ? 'blackboard' : name === 'blackboard' ? 'gradebook' : 'end'
    res.end(`<title>${name}</title><a href="/${next}" target="_blank" style="position:fixed;inset:0;display:block;font-size:40px">${next}</a>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server?.close())

test('a link opened from a page in a folder becomes its subpage, below it, in the folder', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-linksub-'), startUrl: 'data:text/html,<title>Start</title>s' })
  try {
    const ev = <T>(src: string) =>
      app.evaluate((_e, s) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
      }, src) as Promise<T>
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) await ev(`w => w.run('sidebar.toggle')`)
    const apps = await ev<string>(`(w, core) => core.model.createTab({ url: ${JSON.stringify(base + '/apps')} }).id`)
    const folder = await ev<string>(`(w, core) => core.model.createFolder({ name: 'UARK', tabIds: [${JSON.stringify(apps)}] }).id`)
    await ev(`(w, core) => { core.model.activateTab(${JSON.stringify(apps)}); return 1 }`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('apps')
    const click = () =>
      ev(`(w) => { const wc = w.activeLive().wc; const e = { x: 60, y: 60, button: 'left', clickCount: 1 }; wc.sendInputEvent({ type: 'mouseMove', x: 60, y: 60 }); wc.sendInputEvent({ type: 'mouseDown', ...e }); wc.sendInputEvent({ type: 'mouseUp', ...e }); return 1 }`)
    const tab = (title: string) =>
      ev<{ id: string; parentId: string | null; folderId: string | null; order: number } | null>(`(w, core) => { const t = core.model.openTabs.find((t) => t.url.endsWith('/' + ${JSON.stringify(title)})); return t ? { id: t.id, parentId: t.parentId, folderId: t.folderId, order: t.order } : null }`)

    await click()
    await expect.poll(() => tab('blackboard'), { timeout: 10_000 }).not.toBeNull()
    const bb = (await tab('blackboard'))!
    expect(bb.parentId).toBe(apps) // below the page that opened it
    expect(await ev<string>('(w, core) => core.model.activeTabId')).toBe(bb.id) // a normal click shows it
    // Its row sits inside the folder, right after the opener.
    const rowsNow = () => ev<string[]>(`w => w.chrome.webContents.executeJavaScript("[...document.querySelectorAll('.sb-cur [data-dnd-row]')].map((r) => r.dataset.dndRow)")`)
    await expect.poll(async () => (await rowsNow()).includes(bb.id)).toBe(true)
    const rows = await rowsNow()
    expect(rows.indexOf(bb.id)).toBe(rows.indexOf(apps) + 1)
    expect(rows.indexOf(folder)).toBeLessThan(rows.indexOf(apps))

    // From the subpage, the next link lands just after it under the same parent.
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('blackboard')
    await click()
    await expect.poll(() => tab('gradebook'), { timeout: 10_000 }).not.toBeNull()
    const gb = (await tab('gradebook'))!
    expect(gb.parentId).toBe(apps)
    expect(gb.order).toBe(bb.order + 1)
  } finally {
    await app.close()
  }
})
