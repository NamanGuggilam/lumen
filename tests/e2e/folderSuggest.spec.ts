/** Three loose tabs on one site: Lumen offers a smart folder. Create folder groups them and collects new ones; Not now is remembered. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('folder suggestion: offered at three loose tabs, Create folder makes a smart folder, Not now is remembered, private Spaces and the off switch are respected', async () => {
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(`<title>${q.url}</title>page`)
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const port = (srv.address() as AddressInfo).port
  const a = `http://127.0.0.1:${port}` // one "site"
  const b = `http://localhost:${port}` // another
  const app = await launchLumen({ userData: freshUserData('lumen-foldersuggest-') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const open = (url: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, url) // (a tab opened while a folder is current joins that folder)
    const offers = () => ev<{ id: string; text: string; site: string }[]>(`(w, core) => core.toasts.filter((t) => t.kind === 'folderSuggest').map((t) => ({ id: t.id, text: t.text, site: t.folderSuggest.site }))`)
    const invoke = (channel: string, payload: unknown) => ev(`(w, core, x) => w.chrome.webContents.executeJavaScript('window.browserAPI.invoke(' + JSON.stringify(x.channel) + ',' + JSON.stringify(x.payload) + ')')`, { channel, payload })
    await expect.poll(() => ev<number>('(w, core) => core.model.openTabs.length'), { timeout: 15_000 }).toBeGreaterThan(0)
    const space = await ev<string>('(w, core) => core.model.activeSpaceId')

    // 1. Two tabs on a site: nothing. The third: one offer, which grows with a fourth.
    const t1 = await open(`${a}/1`)
    const t2 = await open(`${a}/2`)
    expect(await offers()).toEqual([])
    const t3 = await open(`${a}/3`)
    expect(await offers()).toEqual([{ id: `folder-suggest:${space}|127.0.0.1:${port}`, text: `Group 3 127.0.0.1:${port} tabs into a folder?`, site: `127.0.0.1:${port}` }])
    const t4 = await open(`${a}/4`)
    expect((await offers()).map((o) => o.text)).toEqual([`Group 4 127.0.0.1:${port} tabs into a folder?`])

    // 2. Create folder (through the sidebar's own IPC): a smart folder named after the site holds the four tabs.
    await invoke('folder:fromSuggestion', { spaceId: space, site: `127.0.0.1:${port}` })
    await expect.poll(offers).toEqual([])
    const folder = await ev<{ id: string; name: string; rules: string[] }>(`(w, core) => { const f = core.model.folders.find((x) => x.rules?.length); return { id: f.id, name: f.name, rules: f.rules } }`)
    expect(folder.name).toBe(`127.0.0.1:${port}`)
    expect(folder.rules).toEqual([`127.0.0.1:${port}`])
    expect(await ev<string[]>(`(w, core, f) => core.model.openTabs.filter((t) => t.folderId === f).map((t) => t.id).sort()`, folder.id)).toEqual([t1, t2, t3, t4].sort())
    // A new tab on that site goes straight into the folder, with no new offer.
    const t5 = await open(`${a}/5`)
    expect(await ev<string | null>(`(w, core, id) => core.model.getTab(id).folderId`, t5)).toBe(folder.id)
    expect(await offers()).toEqual([])

    // 3. Not now is remembered for that Space + site, also across more tabs.
    for (const n of [1, 2, 3]) await open(`${b}/${n}`)
    const offer = (await offers())[0]!
    expect(offer.site).toBe(`localhost:${port}`)
    await invoke('toast:dismiss', { id: offer.id })
    await expect.poll(offers).toEqual([])
    await open(`${b}/4`)
    expect(await offers()).toEqual([])
    expect(await ev<unknown>(`(w, core) => core.db.kv.getRaw('folder_suggest_declined')`)).toEqual([`${space}|localhost:${port}`])

    // 4. Never in a private Space.
    await ev(`(w, core) => { const sp = core.model.createSpace({ name: 'Inc', color: '#888888', private: true }); core.model.activateSpace(sp.id); w.__priv = sp.id }`)
    for (const n of [1, 2, 3]) await ev(`(w, core, u) => core.model.createTab({ spaceId: w.__priv, url: u, activate: false })`, `${a}/p${n}`)
    expect(await offers()).toEqual([])

    // 5. Switched off: no offers.
    await ev(`(w, core, s) => { core.model.activateSpace(s); core.setSettings({ sidebar: { suggestFolders: false } }) }`, space)
    const other = `http://127.0.0.2:${port}`
    for (const n of [1, 2, 3]) await open(`${other}/${n}`)
    expect(await offers()).toEqual([])
  } finally {
    await app.close()
    srv.close()
  }
})
