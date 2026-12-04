/** The right panel checks it really drew after a reveal and repairs itself; the strip's form never traps a site or hides mid-use. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('a revealed panel is verified, a lost view is healed, and the add form neither blocks a site nor lets the panel hide', async () => {
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(`<title>${q.url === '/a' ? 'A' : q.url === '/b' ? 'B' : 'Tab'}</title>page`)
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-panelheal-'), startUrl: `${base}/tab` })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
    const [a, b] = await ev<string[]>(`w => { const a = w.panels.add(${JSON.stringify(base + '/a')}, 'A'); const b = w.panels.add(${JSON.stringify(base + '/b')}, 'B'); w.panels.select(a.id); w.testFocused = true; return [a.id, b.id] }`)
    const W = await ev<number>('w => w.win.getContentBounds().width')
    const atEdge = () => ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    const away = () => ev(`w => { w.testCursor = { x: 300, y: 300 }; w.edges.tick() }`)
    const visible = () => ev<boolean>('w => w.edges.view(w.panelSide).visible')
    const pageVisible = (id: string) => ev<boolean>(`w => !!w.panels.views.get(${JSON.stringify(id)})?.view.getVisible()`)
    const verify = () => ev<{ checks: number; heals: number }>('w => w.panelVerify')

    // 1. A healthy reveal is checked and needs no repair.
    await atEdge()
    await expect.poll(() => pageVisible(a!), { timeout: 15_000 }).toBe(true)
    await expect.poll(async () => (await verify()).checks, { timeout: 10_000 }).toBeGreaterThan(0)
    expect((await verify()).heals).toBe(0)

    // 2. The page view and the strip lose their visibility behind Lumen's back: the next check puts them back.
    await ev(`w => { w.panels.views.get(${JSON.stringify(a)}).view.setVisible(false); w.panels.frame.view.setVisible(false); w.verifyPanelShown() }`)
    await expect.poll(async () => (await verify()).heals, { timeout: 10_000 }).toBe(1)
    expect(await pageVisible(a!)).toBe(true)
    expect(await ev<boolean>('w => w.panels.frame.view.getVisible()')).toBe(true)

    // 3. The add form holds the floating panel open while the pointer is away…
    await ev(`w => { w.panels.handleInvoke('panel:openForm', { kind: 'add' }); return 1 }`)
    await away()
    await new Promise((r) => setTimeout(r, 700))
    await ev('w => w.edges.tick()')
    expect(await visible()).toBe(true)
    // …and picking another site leaves the form and shows that site.
    await ev(`w => { w.panels.handleInvoke('panel:select', { id: ${JSON.stringify(b)} }); return 1 }`)
    expect(await ev<unknown>('w => w.panels.uiState().form')).toBeNull()
    await expect.poll(() => pageVisible(b!), { timeout: 10_000 }).toBe(true)
    // With the form gone the panel hides again.
    await expect.poll(async () => { await ev('w => w.edges.tick()'); return visible() }, { timeout: 5_000 }).toBe(false)

    // 4. An abandoned form is closed by a click on the page, so it cannot pin the panel open.
    await atEdge()
    await ev(`w => { w.panels.handleInvoke('panel:openForm', { kind: 'add' }); w.onPageMouseDown(); return 1 }`)
    expect(await ev<unknown>('w => w.panels.uiState().form')).toBeNull()
  } finally {
    await app.close()
    srv.close()
  }
})
