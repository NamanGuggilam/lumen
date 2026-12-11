/** Paper mode: on a paper's page, pointing at a citation or an equation number shows it in a card. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

const PAPER = `<!doctype html><html><head><title>Paper</title><meta name="citation_title" content="Orbits"></head><body style="margin:40px">
<h2 id="S1">1 Introduction</h2>
<p id="p">As shown in <a id="cite" href="#bib.bib7">[7]</a>, the orbit obeys Eq. <a id="eqref" href="#S2.E3">(3)</a>. See <a id="sec" href="#S1">Section 1</a> and <a id="out" href="https://example.com/">elsewhere</a>.</p>
<div style="height:1500px"></div>
<table class="ltx_equation"><tbody><tr id="S2.E3"><td><math><mi>r</mi><mo>=</mo><mn>6</mn><mi>M</mi></math></td><td>(3)</td></tr></tbody></table>
<ul class="ltx_biblist"><li id="bib.bib7">Bardeen, Press and Teukolsky, Rotating black holes (1972)</li></ul>
</body></html>`

test('paper mode: a citation and an equation number show their target in a card; sections and other pages do not', async () => {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url === '/paper' ? PAPER : PAPER.replace('<meta name="citation_title" content="Orbits">', '').replace('ltx_equation', 'eq').replace('ltx_biblist', 'refs'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-paper-'), startUrl: base + '/paper' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Paper')
    const page = <T>(js: string) => ev<T>(`(w, core, js) => w.activeLive().wc.executeJavaScript(js)`, js)
    // A real pointer move onto a link (through Chromium's input pipeline), then read the card from the page.
    const hover = async (id: string) => {
      const at = await page<{ x: number; y: number }>(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
      await ev(`(w, core, a) => { const wc = w.activeLive().wc; wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); wc.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y }); return 1 }`, at)
    }
    const card = () => page<{ kind: string; text: string; ids: number } | null>(`(() => { const c = document.querySelector('[data-lumen-paper-card]'); return c ? { kind: c.getAttribute('data-lumen-paper-card'), text: c.textContent.replace(/\\s+/g, ' ').trim(), ids: c.querySelectorAll('[id]').length } : null })()`)
    // The script took the page as a paper (asked from its own isolated world).
    await expect.poll(() => ev<boolean>(`async (w) => (await w.activeLive().wc.executeJavaScriptInIsolatedWorld(1008, [{ code: '!!window.__lumenPaper' }])) === true`)).toBe(true)

    await hover('cite')
    await expect.poll(card).toEqual({ kind: 'Reference', text: 'ReferenceBardeen, Press and Teukolsky, Rotating black holes (1972)', ids: 0 })
    await hover('eqref')
    await expect.poll(async () => (await card())?.kind).toBe('Equation')
    expect((await card())!.text).toContain('(3)')
    expect(await page<number>(`document.querySelectorAll('[data-lumen-paper-card] math').length`)).toBe(1)
    // The page did not scroll, and the page's own script world sees no Lumen global.
    expect(await page<number>('Math.round(scrollY)')).toBe(0)
    expect(await page<string>('typeof window.__lumenPaper')).toBe('undefined')
    // A section link and an outside link show nothing; the card goes when the pointer leaves.
    await hover('sec')
    await expect.poll(card, { timeout: 5000 }).toBeNull()
    await hover('out')
    await new Promise((r) => setTimeout(r, 500))
    expect(await card()).toBeNull()

    // Not a paper: nothing happens. Off in Settings: the script is not run at all.
    await ev(`async (w, core, u) => { await w.activeLive().wc.loadURL(u); return 1 }`, base + '/plain')
    await expect.poll(() => ev<boolean>(`async (w) => (await w.activeLive().wc.executeJavaScriptInIsolatedWorld(1008, [{ code: 'window.__lumenPaper === undefined && document.readyState === "complete"' }])) === true`)).toBe(true)
    await hover('cite')
    await new Promise((r) => setTimeout(r, 500))
    expect(await card()).toBeNull()
  } finally {
    await app.close()
    server.close()
  }
})
