/** Auto picture in picture: leaving a tab with a playing (unmuted) video pops it out; coming back puts it back. */
import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

let server: Server
let base = ''
const VIDEO = `<title>Video</title><canvas id=c width=160 height=90></canvas><video id=v playsinline></video><script>
const c = document.getElementById('c'), g = c.getContext('2d'); let n = 0
setInterval(() => { g.fillStyle = 'hsl(' + (n++ % 360) + ' 60% 50%)'; g.fillRect(0, 0, 160, 90) }, 30)
const v = document.getElementById('v'); v.srcObject = c.captureStream(30)
</script>`
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url?.startsWith('/video') ? VIDEO : '<title>Other</title>other')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server?.close())

test('switching away pops the video out; switching back returns it; muted videos stay put', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-pip-'), startUrl: base + '/video' })
  const ev = <T>(src: string, arg?: unknown) =>
    app.evaluate((_e, a) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
    }, { src, arg }) as Promise<T>
  const inVideoTab = <T>(js: string) => ev<T>(`(w, core, js) => { const t = core.model.openTabs.find((x) => x.url.includes('/video')); return w.views.get(t.id).wc.executeJavaScript(js, true) }`, js)
  try {
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Video')
    await inVideoTab(`document.getElementById('v').play().then(() => true)`)
    await expect.poll(() => inVideoTab<boolean>(`(() => { const v = document.getElementById('v'); return !v.paused && v.readyState > 2 && v.videoWidth > 0 })()`)).toBe(true)
    const videoTab = await ev<string>('(w, core) => core.model.activeTabId')

    await ev(`(w, core, u) => { core.model.createTab({ url: u }) }`, base + '/other')
    await expect.poll(() => inVideoTab<boolean>('!!document.pictureInPictureElement'), { timeout: 5000 }).toBe(true)

    await ev(`(w, core, id) => core.model.activateTab(id)`, videoTab)
    await expect.poll(() => inVideoTab<boolean>('!!document.pictureInPictureElement'), { timeout: 5000 }).toBe(false)

    // Muted: left alone.
    await inVideoTab(`document.getElementById('v').muted = true; 1`)
    const other = await ev<string>(`(w, core, u) => core.model.openTabs.find((x) => x.url === u).id`, base + '/other')
    await ev(`(w, core, id) => core.model.activateTab(id)`, other)
    await new Promise((r) => setTimeout(r, 800))
    expect(await inVideoTab<boolean>('!!document.pictureInPictureElement')).toBe(false)

    // Setting off: left alone.
    await ev(`(w, core, id) => { core.setSettings({ tabs: { autoPictureInPicture: false } }); core.model.activateTab(id) }`, videoTab)
    await inVideoTab(`document.getElementById('v').muted = false; 1`)
    await ev(`(w, core, id) => core.model.activateTab(id)`, other)
    await new Promise((r) => setTimeout(r, 800))
    expect(await inVideoTab<boolean>('!!document.pictureInPictureElement')).toBe(false)
  } finally {
    await app.close()
  }
})
