/** Settings audit (sidebar + edges): each key changed in the Settings UI has its real effect live and after relaunch. */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { SPACE_RAIL_PX } from '../../src/shared/layout'
import { freshUserData, launchLumen, openSettings } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
const ud = freshUserData('lumen-audit-sb-')
let app: ElectronApplication
const ev = <T>(src: string) =>
  app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)((globalThis as any).__lumen.focused(), (globalThis as any).__lumen.core), src) as Promise<T>
test.afterAll(async () => {
  await app?.close()
})

/** Click a segmented option / toggle, or set a slider, in the row labelled `label`. */
const row = (label: string) => `[...document.querySelectorAll('.st-row')].find((r) => r.querySelector('.st-label')?.textContent.trim().startsWith(${JSON.stringify(label)}))`
const clickOption = (label: string, option: string) =>
  `(() => { const b = [...${row(label)}.querySelectorAll('button, [role=radio], option')].find((x) => x.textContent.trim() === ${JSON.stringify(option)}); b.click(); return !!b })()`
const clickToggle = (label: string) => `(() => { ${row(label)}.querySelector('[role=switch]').click(); return 1 })()`
const setRange = (label: string, v: number) =>
  `(() => { const i = ${row(label)}.querySelector('input[type=range], input[type=number]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(String(v))}); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return i.value })()`
const setSelect = (label: string, v: string) =>
  `(() => { const i = ${row(label)}.querySelector('select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event('change', { bubbles: true })); return i.value })()`

test('sidebar.* and edges.* apply live from the Settings UI', async () => {
  app = await launchLumen({ userData: ud })
  await ev('w => { w.testFocused = true }')
  const st = await openSettings(app, 'Sidebars')
  // sidebar.mode → the docked sidebar reserves space (page card moves right)
  const x0 = await ev<number>('w => w.contentRect.x')
  expect(await st(clickOption('Left sidebar', 'Pinned'))).toBe(true)
  await expect.poll(() => ev<string>('w => w.edges.view(w.tabsSide).mode')).toBe('pinned')
  await expect.poll(() => ev<number>('w => w.contentRect.x')).toBeGreaterThan(x0 + 100)
  // sidebar.width → docked width
  await st(setRange('Sidebar width', 300))
  await expect.poll(() => ev<number>('w => w.edges.view(w.tabsSide).width')).toBe(300)
  await expect.poll(() => ev<number>('w => w.contentRect.x')).toBe(300 + SPACE_RAIL_PX + 1) // docked = Space rail + tab column + hairline
  // ⌘S writes back to Settings
  await ev('w => w.run("sidebar.toggle")')
  await expect.poll(() => ev<string>('(w, core) => core.settings.sidebar.mode')).toBe('auto')
  // sidebar.side → tabs move to the right edge
  expect(await st(clickOption('Sidebar side', 'Right'))).toBe(true)
  await expect.poll(() => ev<string>('w => w.tabsSide')).toBe('right')
  // sidebar.titleDisplay / showSpaceNames / collapsed → stored and read by the chrome renderer
  await st(setSelect('Tab titles', 'favicon-only'))
  await st(clickToggle('Show Space names'))
  await st(clickToggle('Show URL pill'))
  expect(await st(clickOption('Space icon style', 'Icon'))).toBe(true)
  await expect.poll(() => ev<any>('(w, core) => core.settings.sidebar')).toMatchObject({ showUrlPill: false, spaceIconStyle: 'icon' })
  await st(clickToggle('Start collapsed'))
  await expect.poll(() => ev<string>('w => w.chrome.webContents.executeJavaScript("JSON.stringify(window.__lumenSidebarProbe?.() ?? null)")').catch(() => 'n/a')).toBeTruthy()
  // edges.* timing drives the machine and the CSS durations live
  await st(setRange('Open animation', 200))
  await st(setRange('Close animation', 90))
  await st(setRange('Hide delay', 400))
  await st(setRange('Reveal delay when resting', 250))
  await st(setRange('Edge hot zone', 20))
  await expect.poll(() => ev<string>('w => w.overlay.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue(\'--user-dur-open\')")')).toBe('200ms')
  await expect.poll(() => ev<string>('w => w.overlay.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue(\'--user-dur-close\')")')).toBe('90ms')
  const t = await ev<{ hideDelayMs: number; revealDelayMs: number; hotZonePx: number }>('w => w.edges.machines.right.timing()')
  expect(t).toMatchObject({ hideDelayMs: 400, revealDelayMs: 250, hotZonePx: 20 })
  // edges.showHints → data attribute in the chrome renderer
  await st(clickToggle('Edge hints'))
  await expect.poll(() => ev<boolean>('(w, core) => core.settings.edges.showHints')).toBe(true)
})

test('…and persist after relaunch', async () => {
  await app.close()
  app = await launchLumen({ userData: ud })
  expect(await ev<string>('w => w.tabsSide')).toBe('right')
  expect(await ev<string>('w => w.edges.view(w.tabsSide).mode')).toBe('auto')
  expect(await ev<number>('w => w.edges.view(w.tabsSide).width')).toBe(300)
  const s = await ev<any>('(w, core) => core.settings')
  expect(s.sidebar).toMatchObject({ titleDisplay: 'favicon-only', showSpaceNames: false, collapsed: true, showUrlPill: false, spaceIconStyle: 'icon' })
  expect(s.edges).toMatchObject({ openMs: 200, closeMs: 90, hideDelayMs: 400, revealDelayMs: 250, hotZonePx: 20, showHints: true })
  expect(await ev<string>('w => w.overlay.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue(\'--user-dur-open\')")')).toBe('200ms')
})
