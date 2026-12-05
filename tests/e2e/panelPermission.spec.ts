/** A right-panel site can ask for the microphone/camera (or notifications): the same prompt card, over the panel. */
import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test('a right-panel site gets the permission prompt, held open until answered; Block and Allow both work', async () => {
  const srv = createServer((q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(q.url === '/site' ? '<title>Site</title>site' : '<title>Tab</title>tab')
  })
  await new Promise<void>((res) => srv.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  const app = await launchLumen({ userData: freshUserData('lumen-panelperm-'), startUrl: `${base}/tab` })
  try {
    const ev = <T>(src: string) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
    const id = await ev<string>(`w => { const d = w.panels.add(${JSON.stringify(base + '/site')}, 'Site'); w.panels.select(d.id); w.testFocused = true; return d.id }`)
    const W = await ev<number>('w => w.win.getContentBounds().width')
    await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    const page = `w.panels.views.get(${JSON.stringify(id)})?.view.webContents`
    await expect.poll(() => ev<string>(`w => ${page}?.getTitle() ?? ''`), { timeout: 15_000 }).toBe('Site')
    const inPanel = <T>(js: string) => ev<T>(`w => ${page}.executeJavaScript(${JSON.stringify(js)}, true)`)
    const inOverlay = <T>(js: string) => ev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
    const kind = () => ev<string | null>('w => w.overlayHost.kind')
    const ask = (name: string, js: string) => inPanel(`window.__r = window.__r || {}; (${js}).then((v) => (window.__r.${name} = String(v)), (e) => (window.__r.${name} = 'error:' + e.name)); 0`)
    const got = (name: string) => inPanel<string | undefined>(`window.__r && window.__r.${name}`)

    // 1. Microphone: the card appears over the panel, names the panel's site, and Block rejects the request.
    await ask('mic', 'navigator.mediaDevices.getUserMedia({ audio: true })')
    await expect.poll(kind, { timeout: 10_000 }).toBe('permission')
    await expect.poll(() => inOverlay<string>(`document.querySelector('.perm .perm-origin')?.textContent ?? ''`)).toBe(base)
    const rect = await ev<{ x: number; width: number }>('w => w.permissionRect()')
    const frame = await ev<{ x: number; width: number }>('w => w.panelFrame')
    expect(rect.x).toBeGreaterThanOrEqual(frame.x)
    expect(rect.x + rect.width).toBeLessThanOrEqual(frame.x + frame.width)
    // The pointer leaves for the page: the floating panel stays while the prompt waits.
    await ev(`w => { w.testCursor = { x: 300, y: 300 }; w.edges.tick() }`)
    await new Promise((r) => setTimeout(r, 700))
    await ev('w => w.edges.tick()')
    expect(await ev<boolean>('w => w.edges.view(w.panelSide).visible')).toBe(true)
    await inOverlay(`document.querySelector('.perm .btn-secondary').click(); 1`)
    await expect.poll(() => got('mic')).toBe('error:NotAllowedError')
    await expect.poll(kind).toBeNull()

    // 2. Allow + Remember is stored for the site and reused without a prompt.
    await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
    await ask('n1', 'Notification.requestPermission()')
    await expect.poll(kind, { timeout: 10_000 }).toBe('permission')
    await inOverlay(`document.querySelector('.perm-remember input').click(); 1`)
    await inOverlay(`document.querySelector('.perm .btn-primary').click(); 1`)
    await expect.poll(() => got('n1')).toBe('granted')
    expect(await ev<unknown[]>(`(w, core) => core.db.raw.prepare('SELECT origin, permission, decision FROM site_permissions').all()`)).toEqual([{ origin: base, permission: 'notifications', decision: 'allow' }])
    await ask('n2', 'Notification.requestPermission()')
    await expect.poll(() => got('n2')).toBe('granted')
    expect(await kind()).toBeNull()

    // 3. The strip's More button opens the panel menu; "Camera and microphone" shows the card and saves the answer.
    expect(await ev<boolean>(`w => w.panels.frame.view.webContents.executeJavaScript("!!document.querySelector('[data-testid=panel-more]')")`)).toBe(true)
    await ev(`w => { w.panels.contextMenu(${JSON.stringify(id)}).find((i) => i.label.startsWith('Camera and microphone')).run() }`)
    await expect.poll(kind, { timeout: 10_000 }).toBe('permission')
    await expect.poll(() => inOverlay<string>(`document.querySelector('.perm .perm-title')?.textContent ?? ''`)).toBe(`Let ${base} use your camera and use your microphone?`)
    expect(await inOverlay<boolean>(`!!document.querySelector('.perm-remember input')`)).toBe(false)
    await inOverlay(`document.querySelector('.perm .btn-primary').click(); 1`)
    await expect.poll(kind).toBeNull()
    expect(await ev<unknown[]>(`(w, core) => core.db.raw.prepare("SELECT permission, decision FROM site_permissions WHERE permission IN ('camera','microphone') ORDER BY permission").all()`)).toEqual([
      { permission: 'camera', decision: 'allow' },
      { permission: 'microphone', decision: 'allow' },
    ])
    // The site's request is now granted without a second card (fake devices under test).
    await ask('mic2', 'navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getAudioTracks().length)')
    await expect.poll(() => got('mic2'), { timeout: 10_000 }).toBe('1')
    expect(await kind()).toBeNull()

    // 4. With the prompt answered, the panel hides again once the pointer is away.
    await ev(`w => { w.testCursor = { x: 300, y: 300 }; w.edges.tick() }`)
    await expect.poll(async () => { await ev('w => w.edges.tick()'); return ev<boolean>('w => w.edges.view(w.panelSide).visible') }, { timeout: 5_000 }).toBe(false)
  } finally {
    await app.close()
    srv.close()
  }
})
