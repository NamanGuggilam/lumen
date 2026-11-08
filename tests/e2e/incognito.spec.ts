import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let app: ElectronApplication
test.afterAll(async () => {
  await app?.close().catch(() => {})
})

const ev = <T>(src: string) =>
  app.evaluate(
    (_e, a) => {
      const L = (globalThis as any).__lumen
      return new Function('w', 'core', `return (${a.src})(w, core)`)(L.focused(), L.core)
    },
    { src },
  ) as Promise<T>

test('New Incognito Tab switches to one private Space and opens the new-tab palette', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'lumen-incognito-'))
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: userData, LUMEN_START_URL: 'data:text/html,<title>Home</title>home' },
  })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.win), { timeout: 20_000 }).toBe(true)

  const state = () =>
    ev<{ name: string; private: boolean; partition: string; count: number; overlay: string | null }>(`(w, core) => {
      const s = core.model.getSpace(core.model.activeSpaceId)
      return { name: s.name, private: !!s.private, partition: s.partition, count: core.model.spaces.filter((x) => x.private).length, overlay: w.overlayHost.kind }
    }`)

  await ev(`(w) => w.run('tab.incognito')`)
  await expect.poll(async () => (await state()).overlay).toBe('palette')
  const first = await state()
  expect(first).toMatchObject({ name: 'Incognito', private: true, count: 1 })
  expect(first.partition.startsWith('persist:')).toBe(false)

  // Again from another Space: same Incognito Space, no duplicate.
  await ev(`(w, core) => { w.closeOverlay({ animate: false }); core.model.activateSpace(core.model.spaces.find((s) => !s.private && (s.kind ?? 'normal') === 'normal').id) }`)
  await ev(`(w) => w.run('tab.incognito')`)
  await expect.poll(async () => (await state()).overlay).toBe('palette')
  expect(await state()).toMatchObject({ name: 'Incognito', private: true, count: 1 })
})
