/** Scenes: "scene <name>" in the command bar saves the Space's arrangement; "Open scene" brings it back as a group. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('save a scene (tabs, the one you were on, scroll, split) and open it again as a tab group', async () => {
  const server = createServer((req, res) => {
    const name = (req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root'
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${name}</title><div style="height:5000px">${name}</div>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-scenes-'), startUrl: base + '/home' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    const paper = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: true, intoFolder: false }).id`, base + '/paper')
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('paper')
    await ev(`async (w) => { await w.activeLive().wc.executeJavaScript('window.scrollTo(0, 1200)'); return 1 }`)
    await ev('(w, core, ids) => { w.openSplit(ids[0], ids[1], "right"); return 1 }', [paper, home])

    // The command bar offers "Save scene" for "scene <name>" (ranked in the renderer from the same pure code).
    await ev(`async (w) => { await w.saveScene('Physics'); return 1 }`)
    const scenes = () => ev<{ id: string; name: string; tabs: { url: string; scrollY?: number }[]; active?: number; split?: number[] }[]>('(w, core) => core.scenes')
    await expect.poll(async () => (await scenes()).length).toBe(1)
    const [scene] = await scenes()
    expect(scene).toMatchObject({ name: 'Physics', tabs: [{ url: base + '/home' }, { url: base + '/paper', scrollY: 1200 }], active: 1, split: [1, 0] })

    // Close everything of it, then open the scene: a group named Physics with both pages, the paper active, split, scrolled.
    await ev('(w, core) => { w.closeSplit(); return 1 }')
    await ev('(w, core, id) => { w.executePalette({ kind: "openScene", id }); return 1 }', scene!.id)
    await expect.poll(() => ev<{ name: string; group: boolean; urls: string[] }[]>(`(w, core) => core.model.folders.map((f) => ({ name: f.name, group: !!f.group, urls: core.model.openTabs.filter((t) => t.folderId === f.id).sort((a, b) => a.order - b.order).map((t) => t.url) }))`)).toEqual([{ name: 'Physics', group: true, urls: [base + '/home', base + '/paper'] }])
    await expect.poll(() => ev<string>('(w, core) => core.model.getTab(core.model.activeTabId).url')).toBe(base + '/paper')
    expect(await ev<number>('w => w.split?.tabIds.length ?? 0')).toBe(2)
    await expect.poll(() => ev<number>(`async (w) => w.activeLive() ? await w.activeLive().wc.executeJavaScript('Math.round(window.scrollY)') : -1`), { timeout: 15_000 }).toBe(1200)

    // Saving under the same name replaces it; deleting removes it.
    await ev(`async (w) => { await w.saveScene('physics'); return 1 }`)
    await expect.poll(async () => (await scenes()).map((s) => s.name)).toEqual(['physics'])
    await ev('(w, core) => { w.executePalette({ kind: "deleteScene", id: core.scenes[0].id }); return 1 }')
    await expect.poll(async () => (await scenes()).length).toBe(0)
  } finally {
    await app.close()
    server.close()
  }
})
