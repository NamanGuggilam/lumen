/** ⌘T finds text inside open pages ("In open pages"), jumps to the tab with the find bar on the match, and never asks private Spaces. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('⌘T: text inside an open page is found, Enter opens that tab with the text highlighted; private Spaces and the off switch are respected', async () => {
  const pages: Record<string, string> = {
    '/home': '<title>Home</title><p>nothing to see</p>',
    '/paper': '<title>Notes on orbits</title><p>Some filler before the point.</p><p>The innermost stable circular orbit shrinks as the spin grows.</p><p>A second stable circular orbit remark.</p>',
    '/secret': '<title>Hidden</title><p>a private stable circular orbit page</p>',
  }
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(pages[q.url ?? ''] ?? '<title>x</title>')
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-pagetext-'), startUrl: `${base}/home` })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, a) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
      }, { src, arg }) as Promise<T>
    const overlay = <T>(js: string) => ev<T>(`(w, core, js) => w.overlay.webContents.executeJavaScript(js)`, js)
    const type = (text: string) => ev(`(w, core, t) => { for (const ch of t) w.overlay.webContents.sendInputEvent({ type: 'char', keyCode: ch }) }`, text)
    const key = (k: string) => ev(`(w, core, k) => { const wc = w.overlay.webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }) }`, k)
    const heads = () => overlay<string[]>(`[...document.querySelectorAll('.pal-head')].map((h) => h.firstChild?.textContent?.trim() ?? '')`)
    const contentRows = () =>
      overlay<{ title: string; sub: string; bold: string }[]>(
        `[...document.querySelectorAll('[role=option][data-row^="content:"]')].map((r) => ({ title: r.querySelector('.pal-title')?.textContent ?? '', sub: r.querySelector('.pal-sub')?.textContent ?? '', bold: r.querySelector('.pal-sub b')?.textContent ?? '' }))`,
      )
    const openPalette = async () => {
      await ev(`w => { w.run('tab.new'); return 1 }`)
      await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('palette')
    }
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')

    // A background tab with the text, loaded; and the same words in a private Space.
    const paper = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false }).id`, `${base}/paper`)
    await ev(`(w, core, id) => { const home = core.model.activeTabId; core.model.activateTab(id); w.__home = home }`, paper)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Notes on orbits')
    const priv = await ev<string>(`(w, core, u) => { const sp = core.model.createSpace({ name: 'Inc', color: '#888888', private: true }); core.model.activateSpace(sp.id); return core.model.createTab({ spaceId: sp.id, url: u }).id }`, `${base}/secret`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Hidden')
    await ev(`(w, core) => { core.model.activateTab(w.__home) }`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Home')

    // 1. Main answers with the open page only, never the private one.
    const direct = await ev<{ tabId: string; snippet: string; match: [number, number] }[]>(`w => w.searchPageText('Stable Circular')`)
    expect(direct.map((m) => m.tabId)).toEqual([paper])
    expect(direct[0]!.snippet.slice(...direct[0]!.match)).toBe('stable circular')
    expect(direct.some((m) => m.tabId === priv)).toBe(false)
    expect(await ev<unknown[]>(`w => w.searchPageText('st')`)).toEqual([]) // too short

    // 2. In ⌘T: an "In open pages" row with the tab's title and the excerpt, the match in bold.
    await openPalette()
    await type('stable circular')
    await expect.poll(contentRows, { timeout: 10_000 }).toHaveLength(1)
    const row = (await contentRows())[0]!
    expect(row.title).toBe('Notes on orbits')
    expect(row.sub).toContain('innermost stable circular orbit')
    expect(row.bold).toBe('stable circular')
    expect(await heads()).toContain('In open pages')

    // 3. Enter on it: that tab comes forward and the find bar shows the matches.
    await key('Down')
    expect(await overlay<string>(`document.querySelector('[role=option][aria-selected=true]')?.getAttribute('data-row') ?? ''`)).toBe(`content:content:${paper}`)
    await key('Return')
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(paper)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('find')
    await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=find-count]')?.textContent ?? ''`), { timeout: 10_000 }).toBe('1 of 2')
    await key('Escape')

    // 4. A tab whose title already matches is listed once, under Tabs.
    await ev(`(w, core) => { core.model.activateTab(w.__home) }`)
    await openPalette()
    await type('orbits')
    await expect.poll(async () => (await heads()).includes('Tabs'), { timeout: 10_000 }).toBe(true)
    await new Promise((r) => setTimeout(r, 500))
    expect(await contentRows()).toEqual([])
    await key('Escape')

    // 5. Switched off in Settings: nothing is asked.
    await ev(`(w, core) => { core.setSettings({ palette: { searchPageText: false } }) }`)
    expect(await ev<unknown[]>(`w => w.searchPageText('stable circular')`)).toEqual([])
  } finally {
    await app.close()
    srv.close()
  }
})
