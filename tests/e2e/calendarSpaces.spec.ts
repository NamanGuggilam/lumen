/** Calendar Spaces: an event that starts offers a switch to the matching Space; the tab bar shows what is next. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('an event starting offers its Space; the bar shows what is next; off by default and never reads the real calendar in tests', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-cal-'), startUrl: 'data:text/html,<title>Home</title>home' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeSpaceId')
    const physics = await ev<string>(`(w, core) => core.model.createSpace({ name: 'Robotics', color: '#8a9a7b' }).id`)
    await ev('(w, core, id) => { core.model.activateSpace(id); return 1 }', home)
    const events = `[{ title: 'Robotics club', start: Date.now() + 50000, end: Date.now() + 3000000, calendar: 'School' }]`
    // Off (the default): nothing is offered or shown, even with events at hand.
    expect(await ev<string>('(w, core) => core.calendar.state')).toBe('off')
    await ev(`async (w, core) => { core.calendar.setEvents(${events}); await core.calendar.tick(); return 1 }`)
    expect(await ev<number>(`(w, core) => core.toasts.filter((t) => t.kind === 'calendarSpace').length`)).toBe(0)
    expect(await chrome<number>(`document.querySelectorAll('[data-testid="strip-next"]').length`)).toBe(0)

    await ev(`async (w, core) => { core.setSettings({ calendar: { spaces: true } }); await core.calendar.tick(); return 1 }`)
    // The bar shows it; the toast offers the switch.
    await expect.poll(() => chrome<string | null>(`document.querySelector('[data-testid="strip-next"]')?.textContent ?? null`)).toMatch(/^Robotics club(in 1 min|now)$/)
    // Toasts are drawn in the overlay view.
    const overlay = <T>(js: string) => ev<T>(`(w, core, js) => w.overlay.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => overlay<string | null>(`document.querySelector('.toasts')?.textContent ?? null`)).toContain('Robotics club is about to start. Switch to Robotics?')
    await overlay(`document.querySelector('[data-testid="toast-calendar-switch"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeSpaceId')).toBe(physics)
    await expect.poll(() => ev<number>(`(w, core) => core.toasts.filter((t) => t.kind === 'calendarSpace').length`)).toBe(0)
    // It is offered once only.
    await ev('(w, core, id) => { core.model.activateSpace(id); return 1 }', home)
    await ev(`async (w, core) => { await core.calendar.tick(); return 1 }`)
    expect(await ev<number>(`(w, core) => core.toasts.filter((t) => t.kind === 'calendarSpace').length`)).toBe(0)
    // The chip in the bar goes to the Space too.
    await chrome(`document.querySelector('[data-testid="strip-next"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeSpaceId')).toBe(physics)
  } finally {
    await app.close()
  }
})
