import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let wired = false
const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-peek-')), LUMEN_START_URL: page('Home') },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Home')
  wired = await app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.peek)
})
test.afterAll(async () => {
  await app?.close()
})

test.beforeEach(() => {
  test.skip(!wired, 'Peek not wired into __lumen.focused().peek yet')
})

const peek = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const p = (globalThis as any).__lumen.focused().peek
    // eslint-disable-next-line no-new-func
    return new Function('p', `return (${s})`)(p)
  }, src) as Promise<T>

test('open shows a state, a second open replaces it', async () => {
  await app.evaluate(() => {
    const w = (globalThis as any).__lumen.focused()
    w.peek.open('data:text/html,<title>A</title>A'.replace('data:', 'https://example.com/#'), w.activeTab().id, w.activeTab().partition ?? 'persist:default')
  })
  expect(await peek<boolean>('p.state() !== null')).toBe(true)
  await app.evaluate(() => {
    const w = (globalThis as any).__lumen.focused()
    w.peek.open('https://example.org/', w.activeTab().id, w.activeTab().partition ?? 'persist:default')
  })
  expect(await peek<string>('p.state().url')).toContain('example.org')
})

test('expand to tab keeps the same WebContents and places the tab after the opener', async () => {
  const before = await peek<number>('p.webContents().id')
  await app.evaluate(() => (globalThis as any).__lumen.focused().peek.expand('tab'))
  await expect.poll(() => peek<boolean>('p.state() === null')).toBe(true)
  const adopted = await app.evaluate((_e, id) => {
    const w = (globalThis as any).__lumen.focused()
    const t = w.activeTab()
    return w.viewManager?.get(t.id)?.wc.id === id
  }, before)
  expect(adopted).toBe(true)
})

test('close destroys the view', async () => {
  await app.evaluate(() => {
    const w = (globalThis as any).__lumen.focused()
    w.peek.open('https://example.com/', w.activeTab().id, w.activeTab().partition ?? 'persist:default')
    w.peek.close()
    w.peek.finishClose()
  })
  expect(await peek<boolean>('p.state() === null')).toBe(true)
})
