/** Live Favorites tiles: unread count from the tab's title, a loading mark, and a play / pause button for what the tab plays. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('a favorite tile shows the unread count, loading, and a play / pause button that leaves the tab in the background', async () => {
  let hold: (() => void) | null = null
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    if (q.url === '/slow') return void (hold = () => r.end('<title>Slow</title>slow')) // answers only when released
    r.end(q.url === '/mail' ? '<title>(3) Inbox</title>mail' : '<title>Home</title>home')
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-favlive-'), startUrl: `${base}/home` })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    // Dock the sidebar so the tiles render in the chrome view.
    await ev(`w => { if (w.edgeView('left').mode !== 'pinned') { w.run('sidebar.toggle'); w.run('sidebar.toggle') } }`)
    await expect.poll(() => ev<string>(`w => w.edgeView('left').mode`)).toBe('pinned')
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')

    // 1. Unread count: read from the title, updated when the title changes, gone when the count is.
    const mail = await ev<string>(`(w, core, u) => core.model.createTab({ url: u }).id`, `${base}/mail`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('(3) Inbox')
    const favId = await ev<string>(`(w, core, id) => w.addFavorite({ tabId: id }).id`, mail)
    const fav = () => ev<{ badge?: number; loading: boolean; media?: { title: string; playing: boolean } }>(`(w, core, id) => w.snapshot().favorites.find((f) => f.id === id)`, favId)
    const tile = `[data-testid="fav-tile"][data-fav-id="${favId}"]`
    await expect.poll(async () => (await fav()).badge).toBe(3)
    await expect.poll(() => chrome<string>(`document.querySelector('${tile} [data-testid="fav-badge"]')?.textContent ?? ''`)).toBe('3')
    expect(await chrome<string>(`document.querySelector('${tile}').getAttribute('aria-label')`)).toBe('(3) Inbox · 3 unread')
    await ev(`w => w.activeLive().wc.executeJavaScript("document.title = '(120) Inbox'; 1")`)
    await expect.poll(() => chrome<string>(`document.querySelector('${tile} [data-testid="fav-badge"]')?.textContent ?? ''`)).toBe('99+')
    await ev(`w => w.activeLive().wc.executeJavaScript("document.title = 'Inbox'; 1")`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('${tile} [data-testid="fav-badge"]')`)).toBe(false)

    // 2. Loading: marked while its page loads, cleared when it is in.
    await ev(`(w, core, u) => { w.activeLive().wc.loadURL(u).catch(() => {}) }`, `${base}/slow`)
    await expect.poll(() => chrome<string | null>(`document.querySelector('${tile}').getAttribute('data-loading')`), { timeout: 10_000 }).toBe('true')
    await expect.poll(() => hold !== null).toBe(true)
    hold!()
    await expect.poll(() => chrome<string | null>(`document.querySelector('${tile}').getAttribute('data-loading')`), { timeout: 10_000 }).toBeNull()

    // 3. Playing: the tile gets a pause button and the track in its tooltip; clicking it controls the tab without switching to it.
    await ev(`(w, core, id) => { core.model.activateTab(id) }`, home)
    expect(await chrome<boolean>(`!!document.querySelector('${tile} [data-testid="fav-media"]')`)).toBe(false)
    await ev(`(w, core, id) => { w.media.report({ kind: 'tab', id }, { title: 'Clair de Lune', artist: 'Debussy', album: '', artworkUrl: '', playbackState: 'playing' }) }`, mail)
    await expect.poll(() => chrome<string | null>(`document.querySelector('${tile} [data-testid="fav-media"]')?.getAttribute('data-playing') ?? null`)).toBe('true')
    expect(await chrome<string>(`document.querySelector('${tile} [data-testid="fav-media"]').getAttribute('aria-label')`)).toMatch(/^Pause /)
    expect(await chrome<string>(`document.querySelector('${tile}').getAttribute('aria-label')`)).toContain('Playing: Clair de Lune · Debussy')
    // The click reaches main as a media command for that tab (recorded instead of pressing real keys).
    await ev(`(w, core, id) => { const lt = w.views.get(id); w.__sent = []; const orig = lt.wc.send.bind(lt.wc); lt.wc.send = (ch, ...a) => { w.__sent.push(a[0]); return orig(ch, ...a) } }`, mail)
    await chrome(`document.querySelector('${tile} [data-testid="fav-media"]').click(); 1`)
    await expect.poll(() => ev<string[]>('w => w.__sent')).toEqual(['pause'])
    expect(await ev<string>('(w, core) => core.model.activeTabId')).toBe(home) // still on the other tab
    // Paused: the button offers Play.
    await ev(`(w, core, id) => { w.media.report({ kind: 'tab', id }, { title: 'Clair de Lune', artist: 'Debussy', album: '', artworkUrl: '', playbackState: 'paused' }) }`, mail)
    await expect.poll(() => chrome<string | null>(`document.querySelector('${tile} [data-testid="fav-media"]')?.getAttribute("aria-label") ?? ""`)).toMatch(/^Play /)
  } finally {
    ;(hold as (() => void) | null)?.()
    await app.close()
    srv.close()
  }
})
