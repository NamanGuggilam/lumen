/** Zen: the shared switch makes the window calm and rests distracting sites. Local pages only; the test sets Zen directly. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('Zen: resting sites show a calm card and are muted, the window goes calm, an exception still loads, and it all comes back', async () => {
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(`${req.headers.host?.split(':')[0]}${req.url}`)
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${(req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root'}</title>page`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  // "localhost" stands for a distracting site (its subdomains too); 127.0.0.1 is an ordinary site.
  const calmSite = `http://127.0.0.1:${port}`
  const tv = `http://localhost:${port}`
  const app = await launchLumen({ userData: freshUserData('lumen-zen-'), startUrl: calmSite + '/home' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    const title = () => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')
    await expect.poll(title, { timeout: 15_000 }).toBe('home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    await ev(`(w, core) => { core.setSettings({ zen: { sites: ['localhost'], exceptions: ['music.localhost'] } }); return 1 }`)
    // Tests never publish to (or read) the real shared state.
    expect(await ev<boolean>('(w, core) => core.opts.publishZen === undefined && core.zen === false')).toBe(true)

    // A tab already on the site, before Zen.
    const show = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: true, intoFolder: false }).id`, tv + '/show')
    await expect.poll(title, { timeout: 15_000 }).toBe('show')
    const card = () => chrome<string | null>(`document.querySelector('[data-testid="zen-card"]')?.textContent ?? null`)
    const state = () => ev<{ zen: boolean; focus: boolean; rest: string | null; muted: boolean; visible: boolean }>(`(w, core) => { const lt = w.activeLive(); return { zen: core.zen, focus: w.focusMode, rest: lt?.runtime.zenBlocked ?? null, muted: !!lt?.wc.isAudioMuted(), visible: !!lt?.view.getVisible() } }`)
    expect(await card()).toBeNull()

    // Zen on (what the shared switch does): the open page rests under the card, muted and hidden; the window is calm.
    await ev('(w, core) => { core.setZen(true); return 1 }')
    await expect.poll(state).toEqual({ zen: true, focus: true, rest: tv + '/show', muted: true, visible: false })
    await expect.poll(card).toContain('This site is resting while Zen is on')
    expect(await card()).toContain('localhost')
    // The tab bar is cleared down to the tab you are on, with the Zen marker.
    expect(await chrome<{ zen: boolean; shown: number; marker: boolean }>(`(() => { const r = document.querySelector('[data-testid="tab-strip"]'); return { zen: r.classList.contains('zen'), shown: [...r.querySelectorAll('[data-testid="strip-tab"]')].filter((e) => e.getClientRects().length).length, marker: !!document.querySelector('[data-testid="strip-zen"]') } })()`)).toEqual({ zen: true, shown: 1, marker: true })

    // From an ordinary page, going to the site does not load it; "Go back" returns to the page that was there.
    await ev('(w, core, id) => { core.model.activateTab(id); return 1 }', home)
    await expect.poll(title).toBe('home')
    hits.length = 0
    await ev(`(w, core, u) => { void w.activeLive().wc.loadURL(u).catch(() => {}); return 1 }`, tv + '/movie')
    await expect.poll(async () => (await state()).rest).toBe(tv + '/movie')
    await expect.poll(card).toContain('resting')
    expect(await ev<string>('w => w.activeLive().wc.getURL()')).toBe(calmSite + '/home')
    await chrome(`document.querySelector('[data-testid="zen-back"]').click(); 1`)
    await expect.poll(state).toMatchObject({ rest: null, muted: false, visible: true })
    // A new tab straight at the site (a subdomain): the card, and the site is never asked for the page.
    const fresh = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: true, intoFolder: false }).id`, `http://live.localhost:${port}/stream`)
    await expect.poll(async () => (await state()).rest).toBe(`http://live.localhost:${port}/stream`)
    await new Promise((r) => setTimeout(r, 400))
    expect(hits.filter((h) => h.includes('/movie') || h.includes('/stream'))).toEqual([])
    // The exception still loads (music stays on), and so does any other site.
    await ev(`(w, core, u) => core.model.createTab({ url: u, activate: true, intoFolder: false }).id`, `http://music.localhost:${port}/music`)
    await expect.poll(title, { timeout: 15_000 }).toBe('music')
    expect((await state()).rest).toBeNull()
    // A right-panel site that rests does not open.
    await ev(`(w, core, u) => { const d = w.panels.add(u, 'Shows'); w.panels.select(d.id); return 1 }`, tv + '/panel')
    expect(await ev<boolean>('w => w.panels.isOpen')).toBe(false)
    expect(await ev<string[]>(`(w, core) => core.toasts.map((t) => t.text)`)).toContain('Shows is resting while Zen is on')

    // Zen off: the cards go, the tab that never loaded loads, the sound and the window are as before.
    await ev('(w, core) => { core.setZen(false); return 1 }')
    await ev('(w, core, id) => { core.model.activateTab(id); return 1 }', fresh)
    await expect.poll(title, { timeout: 15_000 }).toBe('stream')
    await expect.poll(state).toEqual({ zen: false, focus: false, rest: null, muted: false, visible: true })
    await ev('(w, core, id) => { core.model.activateTab(id); return 1 }', show)
    await expect.poll(state).toMatchObject({ rest: null, muted: false, visible: true })
    expect(await card()).toBeNull()
    expect(await chrome<boolean>(`document.querySelector('[data-testid="tab-strip"]').classList.contains('zen') || !!document.querySelector('[data-testid="strip-zen"]')`)).toBe(false)

    // The Zen command flips the same switch. With "Zen clears the window" off, sites rest but the window stays.
    await ev(`(w, core) => { core.setSettings({ zen: { hideChrome: false } }); w.run('zen.toggle'); return 1 }`)
    await expect.poll(state).toMatchObject({ zen: true, focus: false, rest: tv + '/show' })
    expect(await chrome<boolean>(`document.querySelector('[data-testid="tab-strip"]').classList.contains('zen')`)).toBe(false)
    // Focus mode you turned on yourself is left alone when Zen goes off.
    await ev(`(w, core) => { core.setSettings({ zen: { hideChrome: true } }); return 1 }`)
    await expect.poll(async () => (await state()).focus).toBe(true)
    await chrome(`document.querySelector('[data-testid="zen-off"]').click(); 1`)
    await expect.poll(state).toMatchObject({ zen: false, focus: false, rest: null })
  } finally {
    await app.close()
    server.close()
  }
})
