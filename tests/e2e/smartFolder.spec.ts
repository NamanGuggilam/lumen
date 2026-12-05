/**
 * Smart folders through the sidebar: folder menu → "Make smart folder" → type sites → Enter. Matching loose tabs
 * move in at once, and pages that later navigate to a matching site follow; the folder shows its smart icon.
 */
import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((req, res) => res.setHeader('content-type', 'text/html').end(`<title>${req.headers.host} ${req.url}</title>x`))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
})
test.afterAll(() => server?.close())

test('make a folder smart from its menu; matching tabs file themselves', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-smart-'), startUrl: 'data:text/html,<title>Start</title>start' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, a) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) await ev(`w => w.run('sidebar.toggle')`)
    // localhost:<port> stands in for a site (no network).
    const site = `localhost:${port}`
    const match = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false }).id`, `http://${site}/paper`)
    const other = await ev<string>(`(w, core) => core.model.createTab({ url: 'data:text/html,<title>Other</title>o', activate: false }).id`)
    const folderId = await ev<string>(`(w, core) => { const f = core.model.createFolder({ name: 'Research' }); core.model.setFolderCollapsed(f.id, true); return f.id }`)

    await expect.poll(() => chrome<boolean>(`!!document.querySelector('.sb-cur [data-dnd-row="${folderId}"]')`)).toBe(true)
    await chrome(`document.querySelector('.sb-cur [data-dnd-row="${folderId}"] [data-act="more"]').click()`)
    await expect.poll(() => ev<boolean>('w => !!w.testMenu')).toBe(true)
    const labels = await ev<string[]>('w => w.testMenu.items.map((i) => i.label)')
    const i = labels.findIndex((l) => l.startsWith('Make smart folder'))
    expect(i).toBeGreaterThan(-1)
    await ev(`(w, core, i) => { w.testMenu.pick([i]); return 1 }`, i)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Sites Research collects"]')`)).toBe(true)
    await chrome(`(() => { const i = document.querySelector('input[aria-label="Sites Research collects"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${site}, arxiv.org'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1 })()`)

    await expect.poll(() => ev<string[] | undefined>(`(w, core, id) => core.model.folders.find((f) => f.id === id)?.rules`, folderId)).toEqual([site, 'arxiv.org'])
    expect(await ev<string | null>(`(w, core, id) => core.model.getTab(id).folderId`, match)).toBe(folderId)
    expect(await ev<string | null>(`(w, core, id) => core.model.getTab(id).folderId`, other)).toBe(null)

    // A loose tab that navigates to a matching site follows.
    await ev(`(w, core, id) => { core.model.activateTab(id) }`, other)
    // The tab loads its own page when first shown: let that finish, or the next load can be thrown out with it.
    await expect.poll(() => ev<boolean>(`(w, core, id) => core.model.activeTabId === id && w.activeLive()?.wc.getTitle() === 'Other' && !w.activeLive().wc.isLoading()`, other), { timeout: 10_000 }).toBe(true)
    await ev(`(w, core, u) => w.activeLive().wc.loadURL(u)`, `http://${site}/later`)
    await expect.poll(() => ev<string | null>(`(w, core, id) => core.model.getTab(id).folderId`, other), { timeout: 10_000 }).toBe(folderId)
    // It was the tab you're on: the folder opened so it stays in view, with the smart-folder title.
    expect(await ev<boolean>(`(w, core, id) => core.model.folders.find((f) => f.id === id).collapsed`, folderId)).toBe(false)
    await expect.poll(() => chrome<string>(`document.querySelector('.sb-cur [data-dnd-row="${folderId}"] [data-testid=folder-title]')?.title ?? ''`)).toContain('Smart folder: collects')

    // Saved with the folder in the database.
    expect(await ev<string | null>(`(w, core, id) => JSON.parse(core.db.raw.prepare('SELECT rules FROM folders WHERE id = ?').get(id)?.rules ?? 'null')`, folderId)).toEqual([site, 'arxiv.org'])
  } finally {
    await app.close()
  }
})
