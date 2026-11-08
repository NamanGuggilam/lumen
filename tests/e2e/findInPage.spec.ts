/** ⌘F find bar: typing searches the page with live counts; Enter / ⌘G step through matches; Esc and tab switches close it. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

const PAGE = `data:text/html,${encodeURIComponent('<title>Paper</title><p>black hole one</p><p>a black hole two</p><p>the last black hole</p>')}`

test('find: counts, next / previous, Esc closes; switching tabs closes it', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-find-'), startUrl: PAGE })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, a) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
      }, { src, arg }) as Promise<T>
    const overlay = <T>(js: string) => ev<T>(`(w, core, js) => w.overlay.webContents.executeJavaScript(js)`, js)
    const count = () => overlay<string>(`document.querySelector('[data-testid=find-count]')?.textContent ?? ''`)
    const key = (k: string, shift = false) => ev(`(w, core, a) => { const wc = w.overlay.webContents; const m = a.shift ? ['shift'] : []; wc.sendInputEvent({ type: 'keyDown', keyCode: a.k, modifiers: m }); if (a.k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\\r', modifiers: m }); wc.sendInputEvent({ type: 'keyUp', keyCode: a.k, modifiers: m }) }`, { k, shift })
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Paper')

    await ev(`w => { w.run('find.open'); return 1 }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('find')
    await expect.poll(() => overlay<boolean>(`document.activeElement?.getAttribute('aria-label') === 'Find in page'`)).toBe(true)
    await ev(`(w) => { for (const ch of 'black hole') w.overlay.webContents.sendInputEvent({ type: 'char', keyCode: ch }) }`)
    await expect.poll(() => count()).toBe('1 of 3')
    await key('Enter')
    await expect.poll(() => count()).toBe('2 of 3')
    await ev(`w => { w.run('find.next'); return 1 }`)
    await expect.poll(() => count()).toBe('3 of 3')
    await key('Enter', true)
    await expect.poll(() => count()).toBe('2 of 3')
    await ev(`(w) => { for (const ch of 'xyz') w.overlay.webContents.sendInputEvent({ type: 'char', keyCode: ch }) }`)
    await expect.poll(() => count()).toBe('No matches')

    await key('Escape')
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)

    // ⌘F again remembers the query; switching tabs closes the bar.
    await ev(`w => { w.run('find.open'); return 1 }`)
    await expect.poll(() => overlay<string>(`document.querySelector('[data-testid=find-bar] input')?.value ?? ''`)).toBe('black holexyz')
    await ev(`(w, core) => { core.model.createTab({ url: 'data:text/html,<title>Other</title>o' }) }`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe(null)
  } finally {
    await app.close()
  }
})
