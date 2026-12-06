/** Pinned sites (Favorites) are icons at the start of the top tab bar: always there, click opens, right-click unpins. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('pinned sites show in the tab bar: click opens one (it becomes the joined active tab), Unpin removes it', async () => {
  const server = createServer((req, res) => {
    const name = (req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root'
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${name}</title>${name}`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-strippins-'), startUrl: base + '/home' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    // No pinned sites: no pins in the bar.
    expect(await chrome<number>(`document.querySelectorAll('[data-testid="strip-pins"]').length`)).toBe(0)

    const alpha = await ev<string>(`(w, core, u) => w.addFavorite({ url: u, title: 'Alpha' }).id`, base + '/alpha')
    const beta = await ev<string>(`(w, core, u) => w.addFavorite({ url: u, title: 'Beta' }).id`, base + '/beta')
    const pins = () => chrome<{ id: string; active: boolean; awake: boolean }[]>(`[...document.querySelectorAll('[data-testid="strip-pin"]')].map((e) => ({ id: e.dataset.favId, active: e.classList.contains('active'), awake: e.dataset.awake === 'true' }))`)
    await expect.poll(pins).toEqual([
      { id: alpha, active: false, awake: false },
      { id: beta, active: false, awake: false },
    ])
    // They sit before the tabs, outside the row that scrolls.
    expect(await chrome<boolean>(`(() => { const p = document.querySelector('[data-testid="strip-pins"]'); const t = document.querySelector('[data-testid="strip-tab"]'); return !p.closest('.ts-scroll') && p.getBoundingClientRect().right <= t.getBoundingClientRect().left })()`)).toBe(true)

    // A real click on Beta opens it: its tab is the active one and the icon is the active tab, joined to the page.
    await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
    const at = await chrome<{ x: number; y: number }>(`(() => { const r = document.querySelector('[data-testid="strip-pin"][data-fav-id="${beta}"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
    await ev(`(w, core, a) => { const wc = w.chrome.webContents; wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y }); wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'left', clickCount: 1 }); return 1 }`, at)
    await expect.poll(pins).toEqual([
      { id: alpha, active: false, awake: false },
      { id: beta, active: true, awake: true },
    ])
    expect(await ev<string | undefined>('(w, core) => core.model.getTab(core.model.activeTabId)?.favoriteId')).toBe(beta)
    expect(await ev<string>('(w, core) => core.model.activeTabId')).not.toBe(home)
    const geo = await chrome<{ foot: number; card: number; flare: string }>(`(() => { const p = document.querySelector('[data-testid="strip-pin"].active'); return { foot: Math.round(p.getBoundingClientRect().bottom), card: Math.round(document.querySelector('.page-card, .content-slot').getBoundingClientRect().top), flare: getComputedStyle(p.querySelector('.ts-flare')).display } })()`)
    expect(geo.flare).toBe('block')
    if (process.env.LUMEN_SHOT) await new Promise((r) => setTimeout(r, 800))
    if (process.env.LUMEN_SHOT) require('node:fs').writeFileSync(process.env.LUMEN_SHOT, Buffer.from(await ev<string>(`async (w) => (await w.chrome.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))

    // Right-click: the pinned site's menu. Unpin takes it out of the bar.
    await chrome(`document.querySelector('[data-testid="strip-pin"][data-fav-id="${alpha}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); 1`)
    await expect.poll(() => ev<string[] | null>('w => w.testMenu ? w.testMenu.items.map((i) => i.label) : null')).toEqual([`Back to 127.0.0.1`, 'Open in split view', 'Unpin'])
    await ev('w => { w.testMenu.pick([2]); return 1 }')
    await expect.poll(async () => (await pins()).map((p) => p.id)).toEqual([beta])
  } finally {
    await app.close()
    server.close()
  }
})
