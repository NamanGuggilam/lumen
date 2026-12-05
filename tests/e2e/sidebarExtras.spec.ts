/**
 * Round 10: the sidebar's extra sections (tabs only in the top bar), Back in the sidebar, subpages marked in the tab
 * bar, split view as boxes (third pane across the bottom) with locked tabs and Favorites as panes.
 */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('sidebar extras, back button, subpage marker, and split boxes', async () => {
  const filler = '<p style="height:1400px">filler</p>'
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    const name = (q.url ?? '/').slice(1)
    if (name === 'doc') return r.end(`<title>Doc</title><h1>Kerr metric</h1>${filler}<h2>Geodesics</h2>${filler}<h3>ISCO</h3><h2 style="display:none">Hidden</h2>`)
    r.end(`<title>${name || 'Home'}</title>page`)
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-extras-'), startUrl: `${base}/doc` })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Doc')
    await ev(`(w, core) => { if (w.edgeView('left').mode !== 'pinned') { w.run('sidebar.toggle'); w.run('sidebar.toggle') } }`)
    await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
    const doc = await ev<string>('(w, core) => core.model.activeTabId')

    // The sections exist only while the sidebar is not listing tabs.
    expect(await chrome<boolean>(`!!document.querySelector('.dock [data-testid="sidebar-extras"]')`)).toBe(false)
    await ev(`(w, core) => core.setSettings({ tabs: { layout: 'horizontal' } })`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('.dock [data-testid="sidebar-extras"]')`)).toBe(true)

    // 1. On this page: the visible headings, by level; clicking one scrolls the page there.
    const outline = () => chrome<string[]>(`[...document.querySelectorAll('.dock [data-testid="outline-item"]')].map((b) => b.dataset.level + ':' + b.textContent)`)
    await expect.poll(outline, { timeout: 10_000 }).toEqual(['1:Kerr metric', '2:Geodesics', '3:ISCO'])
    await chrome(`document.querySelectorAll('.dock [data-testid="outline-item"]')[2].click(); 1`)
    await expect.poll(() => ev<number>(`w => w.activeLive().wc.executeJavaScript('window.scrollY')`), { timeout: 10_000 }).toBeGreaterThan(1500)

    // 2. Now playing: a tab's media shows in the card; the button sends pause to that tab.
    expect(await chrome<boolean>(`!!document.querySelector('.dock [data-testid="sidebar-now-playing"]')`)).toBe(false)
    await ev(`(w, core, id) => { const lt = w.views.get(id); w.__sent = []; const o = lt.wc.send.bind(lt.wc); lt.wc.send = (ch, ...a) => { w.__sent.push(a[0]); return o(ch, ...a) }; w.media.report({ kind: 'tab', id }, { title: 'Lecture audio', artist: 'MIT', album: '', artworkUrl: '', playbackState: 'playing' }) }`, doc)
    await expect.poll(() => chrome<string>(`document.querySelector('.dock [data-testid="sidebar-now-playing"] .sb-np-title')?.textContent ?? ''`)).toBe('Lecture audio')
    await chrome(`document.querySelector('.dock [data-testid="sidebar-np-toggle"]').click(); 1`)
    await expect.poll(() => ev<string[]>('w => w.__sent')).toEqual(['pause'])

    // 3. Continue: a visited page that is not open is offered; clicking it opens it.
    await ev(`(w, core, u) => { core.db.history.recordVisit({ url: u, title: 'Old paper', typed: false, at: Date.now() - 1000 }); core.historyChanged(); core.model.createTab({ url: 'about:blank', activate: false, intoFolder: false }) }`, `${base}/old`)
    await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('.dock [data-testid="continue-item"]')].map((b) => b.textContent)`), { timeout: 10_000 }).toContain('Old paper')
    await chrome(`[...document.querySelectorAll('.dock [data-testid="continue-item"]')].find((b) => b.textContent === 'Old paper').click(); 1`)
    await expect.poll(() => ev<boolean>(`(w, core, u) => core.model.openTabs.some((t) => t.url === u)`, `${base}/old`)).toBe(true)

    // 4. Up next is off until you turn it on; tests never read a real calendar.
    expect(await chrome<boolean>(`!!document.querySelector('.dock [data-testid="calendar-enable"]')`)).toBe(true)
    await chrome(`document.querySelector('.dock [data-testid="calendar-enable"]').click(); 1`)
    await expect.poll(() => ev<boolean>('(w, core) => core.settings.sidebar.calendar')).toBe(true)
    await expect.poll(() => chrome<string>(`document.querySelector('.dock [data-testid="extra-upnext"] .sb-extra-note')?.textContent ?? ''`)).toContain('not available')
    // A collapsed section stays collapsed.
    await chrome(`document.querySelector('.dock [data-testid="extra-upnext"] .sb-extra-head').click(); 1`)
    await expect.poll(() => chrome<string | null>(`document.querySelector('.dock [data-testid="extra-upnext"]').getAttribute('data-collapsed')`)).toBe('true')

    // 5. Back in the sidebar's top bar.
    await ev(`(w, core, id) => { core.model.activateTab(id) }`, doc)
    await ev(`(w, core, u) => w.activeLive().wc.loadURL(u)`, `${base}/second`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 10_000 }).toBe('second')
    await expect.poll(() => chrome<boolean>(`document.querySelector('.dock [data-testid="top-back"]').disabled`)).toBe(false)
    await chrome(`document.querySelector('.dock [data-testid="top-back"]').click(); 1`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 10_000 }).toBe('Doc')

    // 6. A tab opened from another is marked as its subpage in the tab bar, joined to it.
    const child = await ev<string>(`(w, core, a) => core.model.createTab({ url: a.u, parentId: a.p, activate: false }).id`, { u: `${base}/child`, p: doc })
    await expect.poll(() => chrome<string | null>(`document.querySelector('[data-testid="strip-tab"][data-tab-id="${child}"]')?.getAttribute('data-child') ?? null`)).toBe('true')
    expect(await chrome<boolean>(`document.querySelector('[data-testid="strip-tab"][data-tab-id="${doc}"]').classList.contains('parent')`)).toBe(true)
    expect(await chrome<boolean>(`!!document.querySelector('[data-testid="strip-tab"][data-tab-id="${child}"] .ts-sub')`)).toBe(true)

    // 7. Split view: two side by side, the third across the bottom, the fourth makes a 2 x 2. A locked tab can be a pane.
    const mk = (t: string) => ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, `${base}/${t}`)
    const [a, b, c] = [await mk('a'), await mk('b'), await mk('c')]
    await ev(`(w, core, id) => core.model.moveTab(id, { pinned: true, index: 0 })`, c) // lock c
    await ev(`(w, core, x) => { w.openSplit(x.doc, x.a, 'right'); w.openSplit(x.doc, x.b, 'right') }`, { doc, a, b })
    const panes = () => ev<{ id: string; row: number; rect: { x: number; y: number; width: number; height: number } }[]>('w => w.paneLayout()')
    const content = await ev<{ x: number; y: number; width: number; height: number }>('w => w.contentRect')
    let p = await panes()
    expect(p.map((x) => x.row)).toEqual([0, 0, 1])
    expect(p[2]!.rect.x).toBe(content.x)
    expect(p[2]!.rect.width).toBe(content.width) // the third pane is the whole bottom row
    expect(p[2]!.rect.y).toBeGreaterThan(p[0]!.rect.y)
    await ev(`(w, core, x) => w.openSplit(x.doc, x.c, 'right')`, { doc, c })
    p = await panes()
    expect(p.map((x) => x.row)).toEqual([0, 0, 1, 1])
    expect(p.map((x) => x.id)).toContain(c) // the locked tab is a pane
    expect(p[2]!.rect.width).toBeLessThan(content.width)
  } finally {
    await app.close()
    srv.close()
  }
})
