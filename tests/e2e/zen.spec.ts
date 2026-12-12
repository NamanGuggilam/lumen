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
    await ev(`(w, core, u) => { w.activeLive().navigate(u); return 1 }`, tv + '/movie') // what typing an address does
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

    // Split view: the resting pane shows the card in its own frame (it used to be blank).
    await ev(`(w, core) => { core.setSettings({ zen: { hideChrome: false } }); return 1 }`)
    await ev('(w, core, ids) => { w.openSplit(ids[0], ids[1], "right"); return 1 }', [home, show])
    await expect.poll(() => ev<number>('w => w.split?.tabIds.length ?? 0')).toBe(2)
    await ev('(w, core) => { core.setZen(true); return 1 }')
    await expect.poll(() => chrome<string[]>(`[...document.querySelectorAll('[data-testid="zen-pane"]')].map((e) => e.textContent)`)).toEqual([expect.stringContaining('This site is resting while Zen is on')])
    await ev('(w, core) => { core.setZen(false); return 1 }')
    await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="zen-pane"]').length`)).toBe(0)
  } finally {
    await app.close()
    server.close()
  }
})

test('task Zen: only the task\'s tabs stay, the rest are parked and come back; pages open only on its sites and the search engine', async () => {
  const hits: string[] = []
  const WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
  const server = createServer((req, res) => {
    const host = req.headers.host?.split(':')[0] ?? ''
    const url = new URL(req.url ?? '/', 'http://x')
    hits.push(`${host}${url.pathname}`)
    if (url.pathname === '/go') return void res.writeHead(302, { location: url.searchParams.get('to')! }).end()
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${url.searchParams.get('t') ?? url.pathname.slice(1)}</title><audio id="a" loop src="${WAV}"></audio>page`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  const at = (host: string, path: string) => `http://${host}:${port}${path}`
  const app = await launchLumen({ userData: freshUserData('lumen-zentask-'), startUrl: at('127.0.0.1', '/home') })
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
    await ev(`(w, core, t) => { core.setSettings({ search: { engine: 'custom', customTemplate: t } }); return 1 }`, at('search.localhost', '/find?q=%s'))
    const open = async (url: string, want: string) => {
      const id = await ev<string>(`(w, core, u) => core.model.createTab({ url: u, activate: true, intoFolder: false }).id`, url)
      await expect.poll(title, { timeout: 15_000 }).toBe(want)
      return id
    }
    const wiley = await open(at('wiley.localhost', '/course?t=Wiley%20ACT%20Prep'), 'Wiley ACT Prep')
    const notes = await open(at('notes.localhost', '/n?t=Notes'), 'Notes')
    const react = await open(at('react.localhost', '/docs?t=React%20Activity'), 'React Activity') // the tab you are on when Zen starts
    const shown = () => ev<string[]>('w => w.snapshot().tabs.map((t) => t.id)')
    const all = await shown()
    expect(all).toEqual(expect.arrayContaining([home, wiley, notes, react]))
    const model = () => ev<string>(`(w, core) => JSON.stringify(core.model.openTabs.map((t) => [t.id, t.spaceId, t.folderId, t.parentId, t.order, t.url]))`)
    const before = await model()

    // Task Zen for "ACT prep", with one suggested site. Only the Wiley tab (by its title) and the notes tab (its site
    // was suggested) stay in the bar; you are moved off the parked tab; the model is untouched; the window is not cleared.
    await ev(`(w, core) => { core.setZen({ on: true, task: 'ACT prep', allow: ['notes.localhost'] }); return 1 }`)
    await expect.poll(async () => (await shown()).sort()).toEqual([wiley, notes].sort())
    expect(await model()).toBe(before)
    expect([wiley, notes]).toContain(await ev<string>('(w, core) => core.model.activeTabId'))
    expect(await ev<boolean>('w => w.focusMode')).toBe(false)
    await expect.poll(() => chrome<string | null>(`document.querySelector('[data-testid="strip-zen"] .ts-zen-name')?.textContent ?? null`)).toBe('Zen: ACT prep')
    await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="strip-tab"]').length`)).toBe(2)
    // Applying the same state again changes nothing (the notification can arrive twice).
    await ev(`(w, core) => { core.setZen({ on: true, task: 'ACT prep', allow: ['notes.localhost'] }); w.applyZen(); return 1 }`)
    expect((await shown()).sort()).toEqual([wiley, notes].sort())

    // Pages: the task's own site and the search engine load; another site shows the card naming the task, unasked.
    await ev('(w, core, id) => { core.model.activateTab(id); return 1 }', wiley)
    hits.length = 0
    const go = (u: string) => ev(`(w, core, u) => { w.activeLive().navigate(u); return 1 }`, u) // what typing an address does
    await go(at('wiley.localhost', '/lesson?t=Lesson'))
    await expect.poll(title, { timeout: 15_000 }).toBe('Lesson')
    await go(at('search.localhost', '/find?q=act&t=Results'))
    await expect.poll(title, { timeout: 15_000 }).toBe('Results')
    const rest = () => ev<string | null>('w => w.activeLive()?.runtime.zenBlocked ?? null')
    const card = () => chrome<string | null>(`document.querySelector('[data-testid="zen-card"]')?.textContent ?? null`)
    await go(at('other.localhost', '/video'))
    await expect.poll(rest).toBe(at('other.localhost', '/video'))
    await expect.poll(card).toContain('Zen: ACT prep')
    expect(await card()).toContain('This site is not part of it.')
    await chrome(`document.querySelector('[data-testid="zen-back"]').click(); 1`)
    await expect.poll(rest).toBeNull()
    // A search result that redirects elsewhere is stopped where it lands.
    await go(at('search.localhost', `/go?to=${encodeURIComponent(at('other.localhost', '/landed'))}`))
    await expect.poll(rest).toBe(at('other.localhost', '/landed'))
    await new Promise((r) => setTimeout(r, 300))
    expect(hits.filter((h) => h.startsWith('other.localhost'))).toEqual([])
    await chrome(`document.querySelector('[data-testid="zen-back"]').click(); 1`)
    // A new tab is allowed under the same rule, and is never parked.
    const fresh = await open(at('wiley.localhost', '/quiz?t=Quiz'), 'Quiz')
    expect(await shown()).toContain(fresh)
    // The right panel is not held to the task: any site opens there.
    await ev(`(w, core, u) => { const d = w.panels.add(u, 'Other'); w.panels.select(d.id); return 1 }`, at('other.localhost', '/panel'))
    expect(await ev<boolean>('w => w.panels.isOpen')).toBe(true)
    await ev('w => { w.panels.close(); return 1 }')

    // The suggested sites arrive a little later (the same notification again): the React tab's site is now part of it.
    await ev(`(w, core) => { core.setZen({ on: true, task: 'ACT prep', allow: ['notes.localhost', 'react.localhost'] }); return 1 }`)
    await expect.poll(async () => (await shown()).sort()).toEqual([wiley, notes, react, fresh].sort())

    // Zen off: every tab is back where it was, in the same order.
    await ev('(w, core) => { core.setZen(false); return 1 }')
    await expect.poll(async () => (await shown()).filter((id) => id !== fresh)).toEqual(all)
    expect(await ev<string>(`(w, core, f) => JSON.stringify(core.model.openTabs.filter((t) => t.id !== f).map((t) => [t.id, t.spaceId, t.folderId, t.parentId, t.order]))`, fresh)).toBe(JSON.stringify((JSON.parse(before) as unknown[][]).map((r) => r.slice(0, 5))))
    expect(await chrome<boolean>(`!!document.querySelector('[data-testid="strip-zen"]')`)).toBe(false)

    // Nothing belongs to the task: the tab you are on stays.
    await ev('(w, core, id) => { core.model.activateTab(id); return 1 }', home)
    await ev(`(w, core) => { core.setZen({ on: true, task: 'taxes' }); return 1 }`)
    await expect.poll(shown).toEqual([home])
    // Turning Zen off from Lumen (the marker) ends the task.
    await chrome(`document.querySelector('[data-testid="strip-zen"]').click(); 1`)
    await expect.poll(() => ev<[boolean, string | null]>('(w, core) => [core.zen, core.zenTask]')).toEqual([false, null])
    expect((await shown()).length).toBe(all.length + 1)

    // Music: the state asks for it, nothing is playing: the music panel loads out of sight and play is pressed.
    await ev(`(w, core, u) => { core.setSettings({ panels: { musicServices: ['custom'], musicCustomUrl: u } }); return 1 }`, at('music.localhost', '/player?t=Player'))
    const music = await ev<string | null>(`w => w.panels.list().find((d) => d.kind === 'music')?.id ?? null`)
    expect(music).not.toBeNull()
    expect(await ev<number | null>('(w, core, id) => w.panels.webContentsIdOf(id)', music)).toBeNull()
    await ev(`(w, core) => { core.setZen({ on: true, music: true }); return 1 }`)
    await expect.poll(() => ev<boolean>('(w, core, id) => w.panels.webContentsIdOf(id) !== null', music)).toBe(true)
    expect(await ev<boolean>('w => w.panels.isOpen')).toBe(false) // out of sight
    // Play was pressed on its page (the sound itself is silent test audio).
    const wcId = await ev<number>('(w, core, id) => w.panels.webContentsIdOf(id)', music)
    await expect.poll(() => app.evaluate(async ({ webContents }, id) => !(await webContents.fromId(id)!.executeJavaScript('document.getElementById("a").paused')), wcId), { timeout: 20_000 }).toBe(true)
  } finally {
    await app.close()
    server.close()
  }
})
