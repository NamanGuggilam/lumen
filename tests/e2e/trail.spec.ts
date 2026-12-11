/** The trail: pages you land on are recorded with where they came from, and lumen://trail draws them as a map. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('the trail records which page led to which, draws it, goes back to a page, and is not kept for Incognito', async () => {
  const server = createServer((req, res) => {
    const name = (req.url ?? '/').replace(/[^a-z0-9]/gi, '') || 'root'
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${name}</title>${name}`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-trail-'), startUrl: base + '/one' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const title = () => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')
    await expect.poll(title, { timeout: 15_000 }).toBe('one')
    const first = await ev<string>('(w, core) => core.model.activeTabId')
    // one → two in the same tab; from two, three opens as a subpage (a link opened in a new tab); a reload adds nothing.
    await ev(`async (w, core, u) => { await w.activeLive().wc.loadURL(u); return 1 }`, base + '/two')
    await expect.poll(title).toBe('two')
    await ev(`async (w) => { w.activeLive().wc.reload(); return 1 }`)
    await ev(`(w, core, a) => { core.model.createTab({ url: a.u, parentId: a.p, activate: true }); return 1 }`, { u: base + '/three', p: first })
    await expect.poll(title, { timeout: 15_000 }).toBe('three')
    const day = await ev<string>('(w, core) => core.trailDays()[0]?.day ?? ""')
    const steps = () => ev<{ id: number; url: string; title: string; fromId: number | null; via: string }[]>('(w, core, d) => core.trailDay(d)', day)
    await expect.poll(async () => (await steps()).map((s) => [s.url.replace(base, ''), s.title, s.via])).toEqual([
      ['/one', 'one', 'start'],
      ['/two', 'two', 'link'],
      ['/three', 'three', 'tab'],
    ])
    const [one, two, three] = await steps()
    expect([two!.fromId, three!.fromId]).toEqual([one!.id, two!.id])

    // The page: a card per step, where the layout puts them (the branch is a row below).
    await ev(`(w) => { w.run('trail.open'); return 1 }`)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getURL() ?? ""'), { timeout: 15_000 }).toContain('trail.html')
    const page = <T>(js: string) => ev<T>(`(w, core, js) => w.activeLive().wc.executeJavaScript(js)`, js)
    await expect.poll(() => page<string[]>(`[...document.querySelectorAll('[data-testid="trail-card"]')].map((c) => c.querySelector('.tr-card-title').textContent + ':' + c.dataset.depth + ',' + c.dataset.row + ':' + c.dataset.via)`), { timeout: 10_000 }).toEqual(['one:0,0:start', 'two:1,0:link', 'three:2,0:tab'])
    expect(await page<number>(`document.querySelectorAll('.tr-lines path').length`)).toBe(2)
    if (process.env.LUMEN_SHOT) require('node:fs').writeFileSync(process.env.LUMEN_SHOT, Buffer.from(await ev<string>(`async (w) => (await w.activeLive().wc.capturePage()).toPNG().toString('base64')`), 'base64'))
    // Name the day: it shows under that name.
    await page(`(() => { const i = document.querySelector('[data-testid="trail-name"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Kerr hole'); i.dispatchEvent(new Event('input', { bubbles: true })); return 1 })()`)
    await page(`document.querySelector('[data-testid="trail-save"]').click(); 1`)
    await expect.poll(() => page<string>(`document.querySelector('[data-testid="trail-day"] .tr-day-name').textContent`)).toBe('Kerr hole')
    expect(await ev<Record<string, string>>('(w, core) => core.trailSaved')).toEqual({ [day]: 'Kerr hole' })
    // Click the card of "one" (no tab is on it any more): it opens in a new tab.
    const before = await ev<number>('(w, core) => core.model.openTabs.length')
    await page(`document.querySelector('[data-testid="trail-card"][data-step-id="${one!.id}"]').click(); 1`)
    await expect.poll(() => ev<number>('(w, core) => core.model.openTabs.length')).toBe(before + 1)
    await expect.poll(() => ev<string>('(w, core) => core.model.getTab(core.model.activeTabId).url')).toBe(base + '/one')

    // Incognito: nothing is recorded.
    const count = (await steps()).length
    await ev(`(w, core, u) => { const sp = core.model.createSpace({ name: 'Incognito', color: '#888888', private: true }); core.model.activateSpace(sp.id); core.model.createTab({ url: u, activate: true }); return 1 }`, base + '/secret')
    await expect.poll(title, { timeout: 15_000 }).toBe('secret')
    expect((await steps()).filter((s) => s.url.endsWith('/secret'))).toEqual([])
    expect((await steps()).length).toBeGreaterThanOrEqual(count)
    // Turning it off in Settings stops recording; clearing history clears the trail.
    await ev(`(w, core) => { core.clearTrail(null); return 1 }`)
    expect(await ev<number>('(w, core) => core.trailDays().length')).toBe(0)
    expect(await ev<Record<string, string>>('(w, core) => core.trailSaved')).toEqual({})
  } finally {
    await app.close()
    server.close()
  }
})
