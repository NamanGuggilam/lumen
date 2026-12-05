import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen, openSettings } from './helpers/launch'

/**
 * Settings audit (appearance / startup / panels keys): every value is changed through the REAL Settings
 * controls (no settings:set), then the live effect is asserted without restart, then the app is relaunched
 * on the same userData and the value + effect are asserted again.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const userData = freshUserData('lumen-audit-appearance-')
let app: ElectronApplication
let inSettings: <T>(js: string) => Promise<T>

/** Runs `fn(w, core, electron)` in main with the focused window. */
const main = <T>(src: string) =>
  app.evaluate((electron, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'electron', `return (${s})(w, core, electron)`)(L.focused(), L.core, electron)
  }, src) as Promise<T>
const chrome = <T>(js: string) => main<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const overlay = <T>(js: string) => main<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
const settings = <T>(path: string) => main<T>(`(w, core) => core.settings.${path}`)

/** Page-side driver: finds a Settings row by label and drives its real control. */
const DRIVER = `
window.__a = window.__a || (() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const row = (label, sel) => {
    const r = [...document.querySelectorAll('.st-row')].find((r) => r.querySelector('.st-label')?.textContent.trim() === label && (!sel || r.querySelector(sel)))
    if (!r) throw new Error('no row ' + label)
    return r
  }
  const setNative = (el, v, evt) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event(evt, { bubbles: true }))
  }
  return {
    category: async (name) => {
      const b = [...document.querySelectorAll('.st-nav-item, nav button')].find((b) => b.textContent.trim() === name)
      b.click(); await wait(150)
    },
    has: (label) => [...document.querySelectorAll('.st-row .st-label')].some((l) => l.textContent.trim() === label),
    slider: async (label, v) => { const i = row(label, 'input[type=range]').querySelector('input[type=range]'); setNative(i, v, 'input'); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await wait(100) },
    text: async (label, v) => { const i = row(label, 'input.st-text').querySelector('input.st-text'); i.focus(); setNative(i, v, 'input'); i.blur(); await wait(100) },
    hex: async (label, v) => { const i = row(label, 'input.st-hex').querySelector('input.st-hex'); setNative(i, v, 'input'); await wait(100) },
    css: async (label, v) => { const i = row(label, 'textarea').querySelector('textarea'); i.focus(); setNative(i, v, 'input'); i.blur(); await wait(100) },
    pick: async (label, text) => { const b = [...row(label, '.st-seg').querySelectorAll('button')].find((b) => b.textContent.trim() === text); if (!b) throw new Error('no option ' + text); b.click(); await wait(100) },
    select: async (label, v) => { const i = row(label, 'select').querySelector('select'); setNative(i, v, 'change'); await wait(100) },
    toggle: async (label) => { row(label, '.st-toggle').querySelector('.st-toggle').click(); await wait(100) },
    icon: async (v) => { document.querySelector('.st-appicon[data-icon=' + v + ']').click(); await wait(100) },
    button: async (label, text) => { [...row(label, 'button').querySelectorAll('button')].find((b) => b.textContent.trim() === text).click(); await wait(100) },
  }
})(); 1`
const ui = async (call: string) => {
  await inSettings(DRIVER)
  return inSettings<any>(`window.__a.${call}`)
}
const css = (name: string, sel = ':root') => chrome<string>(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).getPropertyValue(${JSON.stringify(name)}).trim()`)
const oCss = (name: string) => overlay<string>(`getComputedStyle(document.documentElement).getPropertyValue(${JSON.stringify(name)}).trim()`)

const HOME = 'data:text/html,<title>Home</title>home'
const CUSTOM_MUSIC = 'https://music.example.com/'

test.afterAll(async () => {
  await app?.close()
})

test('launch + change every appearance/startup/panels setting through the Settings UI', async () => {
  app = await launchLumen({ userData })
  inSettings = await openSettings(app, 'Appearance')

  // ── Appearance ──
  await ui(`pick('Theme', 'Dark')`)
  await ui(`hex('Accent colour', '#5b7f6a')`)
  await ui(`text('Interface font', 'Helvetica Neue')`)
  await ui(`text('Serif font', 'Georgia')`)
  await ui(`slider('Interface text size', 16)`)
  await ui(`hex('Window colour (light)', '#f0efe6')`)
  await ui(`hex('Card colour (light)', '#fafaf0')`)
  await ui(`hex('Window colour (dark)', '#1a1d1b')`)
  await ui(`hex('Card colour (dark)', '#202421')`)
  await ui(`slider('Corner radius', 16)`)
  await ui(`slider('Page inset', 14)`)
  await ui(`pick('Density', 'Compact')`)
  await ui(`slider('Glass blur', 30)`)
  await ui(`slider('Glass tint', 0.4)`)
  await ui(`slider('Overlay snapshot quality', 0.5)`)
  await ui(`pick('Reduce motion', 'On')`)
  await ui(`slider('Animation speed', 1.5)`)
  await ui(`icon('glow')`)

  // Vibrancy: spy on the live window, then change through the UI.
  await main(`w => { w.__vib = []; const o = w.win.setVibrancy.bind(w.win); w.win.setVibrancy = (v) => { w.__vib.push(v); return o(v) }; const m = w.win.setBackgroundMaterial?.bind(w.win); if (m) { w.__mat = []; w.win.setBackgroundMaterial = (v) => { w.__mat.push(v); return m(v) } } }`)
  if (process.platform === 'darwin') {
    await ui(`select('macOS window material', 'under-window')`)
    expect(await ui(`has('Windows window material')`)).toBe(false) // Windows-only: hidden on macOS
  } else if (process.platform === 'win32') {
    await ui(`select('Windows window material', 'mica')`)
    expect(await ui(`has('macOS window material')`)).toBe(false)
  }

  // ── General ──
  await ui(`category('General')`)
  await ui(`text('Your name', 'Ada')`)
  await ui(`text('Start page', ${JSON.stringify(HOME)})`)

  // ── Right panel ──
  await ui(`category('Right panel')`)
  // What plays in the panel shows at the foot of the icon rail (default on); the switch removes it.
  const railNp = () => main<boolean>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("!!document.querySelector('[data-testid=rail-now-playing]')")`)
  await main(`w => { w.panels.setNowPlaying({ source: { kind: 'panel', id: w.panels.list()[0].id }, title: 't', artist: 'a', playbackState: 'playing' }) }`)
  await expect.poll(railNp).toBe(true)
  await ui(`toggle('Now playing in the rail')`)
  await expect.poll(railNp).toBe(false)
  await ui(`pick('Music panels', 'YouTube Music')`)
  await ui(`pick('Music panels', 'Custom…')`)
  await ui(`text('Custom music address', ${JSON.stringify(CUSTOM_MUSIC)})`)

  // ── Advanced ──
  await ui(`category('Advanced')`)
  await ui(`css('Custom CSS', ':root { --audit-custom: 7; }')`)
  await ui(`toggle('Slow motion')`)

  // Onboarding row: arrange "already done" (precondition, not under test), then use the real button.
  await main(`(w, core) => core.setSettings({ startup: { onboardingDone: true } })`)
  await ui(`category('General')`)
  await ui(`button('Welcome tour', 'Show again')`)

  // ── store sanity (necessary, not sufficient) ──
  const s = await main<any>('(w, core) => core.settings')
  expect(s.appearance).toMatchObject({ theme: 'dark', accent: '#5b7f6a', radius: 16, pageInset: 14, density: 'compact', reduceMotion: 'on', motionScale: 1.5, appIcon: 'glow', customCSS: ':root { --audit-custom: 7; }' })
  expect(s.appearance.font).toMatchObject({ ui: 'Helvetica Neue', serif: 'Georgia', size: 16 })
  expect(s.appearance.colors).toEqual({ light: { background: '#f0efe6', surface: '#fafaf0' }, dark: { background: '#1a1d1b', surface: '#202421' } })
  expect(s.appearance.glass).toMatchObject({ blur: 30, tintOpacity: 0.4, snapshotScale: 0.5 })
  expect(s.developer.slowMotion).toBe(true)
  expect(s.nowPlaying.pill).toBe(false)
  expect(s.profile.name).toBe('Ada')
  expect(s.startup).toEqual({ homeUrl: HOME, onboardingDone: false })
  expect(s.panels.musicServices).toEqual(['spotify', 'youtube-music', 'custom'])
  expect(s.panels.musicCustomUrl).toBe(CUSTOM_MUSIC)
})

/** Assertions on the chrome/overlay renderers + main that hold both live and after relaunch. */
async function assertAppearanceEffects(): Promise<void> {
  // theme
  expect(await main<string>('(w, c, e) => e.nativeTheme.themeSource')).toBe('dark')
  expect(await chrome<string>('document.documentElement.dataset.theme')).toBe('dark')
  expect(await overlay<string>('document.documentElement.dataset.theme')).toBe('dark')
  // accent + colours (dark mode is active)
  expect(await css('--accent')).toBe('#5b7f6a')
  expect(await oCss('--accent')).toBe('#5b7f6a')
  expect(await css('--surface')).toBe('#202421')
  expect(await css('--bg')).toBe('#1a1d1b')
  // fonts + size
  expect(await chrome<string>('getComputedStyle(document.body).fontFamily')).toContain('Helvetica Neue')
  expect(await chrome<string>('getComputedStyle(document.body).fontSize')).toBe('16px')
  expect(await css('--font-serif')).toContain('Georgia')
  // radius + inset: CSS and the native page view rect agree
  expect(await css('--radius-card')).toBe('16px')
  expect(await chrome<string>(`getComputedStyle(document.querySelector('.page-card')).borderTopLeftRadius`)).toBe('16px')
  expect(await main<number>('w => w.pageRadius')).toBe(15)
  const card = await chrome<{ left: number; top: number }>(`(() => { const r = document.querySelector('.page-card').getBoundingClientRect(); return { left: r.left, top: r.top } })()`)
  expect(card.left).toBe(14)
  expect(await main<{ x: number; y: number }>('w => w.contentRect')).toMatchObject({ x: 15, y: 55 }) // inset + 1px border (+ the 40px tab bar above the page)
  // density
  expect(await chrome<string>('document.documentElement.dataset.density')).toBe('compact')
  expect(await css('--row-height')).toBe('28px')
  // glass
  expect(await css('--blur')).toBe('30px')
  expect(await css('--user-tint')).toBe('0.4')
  expect(await oCss('--blur')).toBe('30px')
  // motion: reduce + scale (1.5) × slow motion (10)
  expect(await chrome<string>('document.documentElement.dataset.reduceMotion')).toBe('true')
  expect(await css('--slide')).toBe('0')
  expect(await css('--motion-scale')).toBe('15')
  // custom CSS (chrome + overlay)
  expect(await css('--audit-custom')).toBe('7')
  expect(await oCss('--audit-custom')).toBe('7')
  // dock icon
  if (process.platform === 'darwin') expect(await app.evaluate(() => (globalThis as any).__lumen.appIcon())).toBe('glow')
}

test('appearance settings apply live, without restart', async () => {
  await assertAppearanceEffects()

  // macOS window material reached the native window (no getter exists, so the spy recorded it).
  if (process.platform === 'darwin') expect(await main<string[]>('w => w.__vib')).toContain('under-window')
  if (process.platform === 'win32') expect(await main<string[]>('w => w.__mat')).toContain('mica')

  // Now playing in the rail: switched off, the rail no longer shows it (and no floating pill exists any more).
  expect(await main<boolean>(`async (w) => w.panels.frame.view.webContents.executeJavaScript("!!document.querySelector('[data-testid=rail-now-playing]')")`)).toBe(false)
  expect(await main<boolean>('w => !!w.panels.pillView?.view.getVisible()')).toBe(false)

  // Music services: panels created for each chosen service, custom URL applied.
  const panels = await main<{ service?: string; url: string; kind: string }[]>('w => w.panels.list()')
  expect(panels.filter((p) => p.kind === 'music').map((p) => p.service)).toEqual(['spotify', 'youtube-music', 'custom'])
  expect(panels.find((p) => p.service === 'custom')?.url).toBe(CUSTOM_MUSIC)

  // Overlay style + snapshot quality: glass uses a snapshot at ~50% width; then Solid via the UI drops it.
  await main(`w => w.openOverlay('url')`)
  await expect.poll(() => overlay<number>(`document.querySelector('img.snapshot')?.naturalWidth ?? 0`), { timeout: 10_000 }).toBeGreaterThan(400)
  expect(await overlay<boolean>(`!!document.querySelector('.urlbar.card.glass')`)).toBe(true)
  await main('w => w.closeOverlay()')
  await openSettings(app) // settings tab is still the active tab; ensure page ready
  await ui(`category('Appearance')`)
  await ui(`pick('Overlay style', 'Solid')`)
  expect(await settings<string>('appearance.glass.overlayStyle')).toBe('solid')
  await main(`w => w.openOverlay('url')`)
  await expect.poll(() => overlay<boolean>(`!!document.querySelector('.urlbar.card.solid')`), { timeout: 10_000 }).toBe(true)
  expect(await overlay<boolean>(`!!document.querySelector('img.snapshot')`)).toBe(false)
  await main('w => w.closeOverlay()')

  // Slow motion off/on is covered by --motion-scale (15 = 1.5 × 10) above.
})

test('new tab uses the start page; the greeting uses the name and serif font', async () => {
  const url = await inSettings<string>(`window.browserAPI.invoke('tab:create', { activate: false }).then(() => 1)`).then(() => main<string>(`(w, core) => core.model.tabs[core.model.tabs.length - 1].url`))
  expect(url).toBe(HOME)
  // Close every tab -> the empty-state greeting shows.
  await main(`(w, core) => { for (const t of [...core.model.tabs]) { try { core.model.closeTab(t.id) } catch {} } }`)
  await expect.poll(() => chrome<string>(`document.querySelector('.greeting-title')?.textContent ?? ''`), { timeout: 10_000 }).toMatch(/^Good (morning|afternoon|evening), Ada$/)
  expect(await chrome<string>(`getComputedStyle(document.querySelector('.greeting-title')).fontFamily`)).toContain('Georgia')
})

test('relaunch: values and effects persist', async () => {
  await app.close()
  app = await launchLumen({ userData, env: { LUMEN_ONBOARDING: '1' } })
  await assertAppearanceEffects()
  expect(await settings<string>('appearance.glass.overlayStyle')).toBe('solid')
  expect(await settings<string>('appearance.glass.macVibrancy')).toBe(process.platform === 'darwin' ? 'under-window' : 'sidebar')
  expect(await settings<boolean>('nowPlaying.pill')).toBe(false)
  expect(await settings<string>('profile.name')).toBe('Ada')
  expect(await settings<string>('startup.homeUrl')).toBe(HOME)
  expect(await settings<boolean>('developer.slowMotion')).toBe(true)
  const panels = await main<{ service?: string; url: string; kind: string }[]>('w => w.panels.list()')
  expect(panels.filter((p) => p.kind === 'music').map((p) => p.service)).toEqual(['spotify', 'youtube-music', 'custom'])
  expect(panels.find((p) => p.service === 'custom')?.url).toBe(CUSTOM_MUSIC)
  // "Show again" took effect: the welcome tab opens on this launch.
  expect(await main<boolean>(`(w, core) => core.model.tabs.some((t) => t.url === 'lumen://welcome')`)).toBe(true)
  // Name + serif on the greeting again.
  await main(`(w, core) => { for (const t of [...core.model.tabs]) { try { core.model.closeTab(t.id) } catch {} } }`)
  await expect.poll(() => chrome<string>(`document.querySelector('.greeting-title')?.textContent ?? ''`), { timeout: 10_000 }).toMatch(/, Ada$/)
})
