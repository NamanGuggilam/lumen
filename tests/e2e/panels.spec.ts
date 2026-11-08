import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Needs the integrator's wiring: the focused window must expose its PanelHost as
 * `panels` on the LUMEN_TEST hook (`__lumen.focused().panels`). Skipped until then.
 */
let app: ElectronApplication
let wired = false

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-e2e-panels-')) },
  })
  await expect
    .poll(() => app.evaluate(() => Boolean((globalThis as any).__lumen?.focused()?.panels)), { timeout: 20_000 })
    .toBe(true)
  wired = true
})
test.afterAll(async () => {
  await app?.close()
})

const host = <T>(fn: string) =>
  app.evaluate((_e, src) => new Function('p', `return (${src})(p)`)((globalThis as any).__lumen.focused().panels), fn) as Promise<T>

test('default Music panel is created, selectable and survives hide/show', async () => {
  test.skip(!wired, 'PanelHost is not wired into the window yet')
  // Music, then the built-in Claude panel (never saved with the user's panels).
  expect(await host<string[]>(`p => p.list().map(d => d.builtin ? d.id : d.kind)`)).toEqual(['music', 'claude'])
  await host<void>('p => p.setVisible(true)')
  await host<void>('p => p.setVisible(false)')
  expect(await host<number>('p => p.list().length')).toBe(2)
})

test('adding a site creates a second, active panel', async () => {
  test.skip(!wired, 'PanelHost is not wired into the window yet')
  const id = await host<string>(`p => p.add('https://example.com/').id`)
  expect(await host<string>('p => p.activeId')).toBe(id)
})
