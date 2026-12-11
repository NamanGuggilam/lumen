/** Live clippings: point at a piece of a page to pin it to the tab bar; it is read again from the page. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('pin a piece of a page to the tab bar; it updates from the open tab and from a load out of sight; click opens the page', async () => {
  let score = 3
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<title>Game</title><body style="margin:60px"><h1>Game</h1><div class="row"><span>Home</span> <b id="score">${score} : 1</b></div><p id="other">other</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-clip-'), startUrl: base + '/game' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    const page = <T>(js: string) => ev<T>(`(w, core, js) => w.activeLive().wc.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Game')
    const gameTab = await ev<string>('(w, core) => core.model.activeTabId')

    // Start picking (the command), then really move onto the score and click it.
    await ev(`(w) => { w.run('page.clip'); return 1 }`)
    await expect.poll(() => page<number>(`document.querySelectorAll('[data-lumen-clip-hint]').length`)).toBe(1)
    const at = await page<{ x: number; y: number }>(`(() => { const r = document.getElementById('score').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
    await page(`window.__clicks = 0; document.addEventListener('click', () => window.__clicks++); 1`)
    await ev(`(w, core, a) => { const wc = w.activeLive().wc; wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y }); wc.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'left', clickCount: 1 }); return 1 }`, at)
    const clips = () => ev<{ id: string; url: string; selector: string; text: string; missing?: boolean }[]>('(w, core) => core.clippings')
    await expect.poll(async () => (await clips()).map((c) => [c.url, c.selector, c.text])).toEqual([[base + '/game', '#score', '3 : 1']])
    // The picker is gone and the page never saw the click.
    expect(await page<number>(`document.querySelectorAll('[data-lumen-clip-hint], [data-lumen-clip-box]').length`)).toBe(0)
    expect(await page<number>('window.__clicks')).toBe(0)
    const chip = () => chrome<string[]>(`[...document.querySelectorAll('[data-testid="strip-clip"]')].map((e) => e.textContent + (e.dataset.missing ? ' (missing)' : ''))`)
    await expect.poll(chip).toEqual(['3 : 1'])
    const [clip] = await clips()

    // The page changes while its tab is open: a refresh reads it from the tab.
    await page(`document.getElementById('score').textContent = '4 : 1'; 1`)
    await ev('async (w, core, id) => { await w.refreshClippings(id); return 1 }', clip!.id)
    await expect.poll(chip).toEqual(['4 : 1'])

    // No tab on the page: a refresh loads it out of sight (the server now says 7).
    score = 7
    await ev(`async (w, core, u) => { await w.activeLive().wc.loadURL(u); return 1 }`, 'data:text/html,<title>Else</title>else')
    const views = await ev<number>(`() => require('electron').webContents.getAllWebContents().length`).catch(() => -1)
    await ev('async (w, core, id) => { await w.refreshClippings(id); return 1 }', clip!.id)
    await expect.poll(chip, { timeout: 20_000 }).toEqual(['7 : 1'])
    if (views >= 0) await expect.poll(() => ev<number>(`() => require('electron').webContents.getAllWebContents().length`)).toBe(views) // the hidden view is gone

    // Click the chip: no tab is on the page now, so it opens. Remove takes it out of the bar.
    const before = await ev<number>('(w, core) => core.model.openTabs.length')
    await chrome(`document.querySelector('[data-testid="strip-clip"]').click(); 1`)
    await expect.poll(() => ev<number>('(w, core) => core.model.openTabs.length')).toBe(before + 1)
    await expect.poll(() => ev<string>('(w, core) => core.model.getTab(core.model.activeTabId).url')).toBe(base + '/game')
    expect(await ev<string>('(w, core) => core.model.activeTabId')).not.toBe(gameTab)
    await chrome(`document.querySelector('[data-testid="strip-clip"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); 1`)
    await expect.poll(() => ev<string[] | null>('w => w.testMenu ? w.testMenu.items.map((i) => i.label) : null')).toEqual(['Open its page', 'Refresh now', 'Remove'])
    await ev('w => { w.testMenu.pick([2]); return 1 }')
    await expect.poll(chip).toEqual([])
    expect(await clips()).toEqual([])
  } finally {
    await app.close()
    server.close()
  }
})
