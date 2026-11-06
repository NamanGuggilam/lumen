import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-snooze-')), LUMEN_START_URL: page('Home') },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Home')
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>

test('snoozing the active tab hides it, frees its view and activates another tab', async () => {
  const id = await ev<string>(`(w, core) => core.model.createTab({ url: ${JSON.stringify(page('Later'))} }).id`)
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""')).toBe('Later')
  await ev(`w => w.snoozeTab(${JSON.stringify(id)}, Date.now() + 3_600_000)`)
  expect(await ev<string>('w => w.activeTab().title')).toBe('Home')
  expect(await ev<boolean>(`w => w.snapshot().tabs.some((t) => t.id === ${JSON.stringify(id)})`)).toBe(false)
  await expect.poll(() => ev<boolean>(`w => w.views.isLive(${JSON.stringify(id)})`)).toBe(false)
  const listed = await ev<{ id: string }[]>('(w, core) => core.listSnoozed()')
  expect(listed.map((t) => t.id)).toEqual([id])
})

test('waking it brings it back at the top of its Space', async () => {
  const id = await ev<string>('(w, core) => core.listSnoozed()[0].id')
  await ev(`(w, core) => core.unsnoozeTab(${JSON.stringify(id)}, true)`)
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""')).toBe('Later')
  expect(await ev<number>('(w, core) => core.listSnoozed().length')).toBe(0)
  const order = await ev<string[]>('(w, core) => core.model.visualOrder(core.model.activeSpaceId)')
  expect(order[0]).toBe(id)
})

test('locked tabs refuse to snooze with a toast', async () => {
  const id = await ev<string>('w => w.activeTab().id')
  await ev(`(w, core) => core.model.lockTab(${JSON.stringify(id)})`)
  await ev(`w => w.snoozeTab(${JSON.stringify(id)}, Date.now() + 60_000)`)
  expect(await ev<number>('(w, core) => core.listSnoozed().length')).toBe(0)
  expect(await ev<string[]>('(w, core) => core.toasts.map((t) => t.kind)')).toContain('locked')
})

test('a Done tab that was a subpage restores under its old parent', async () => {
  const ids = await ev<{ parent: string; child: string }>(`(w, core) => {
    const parent = core.model.createTab({ url: ${JSON.stringify(page('Parent'))}, activate: false })
    const child = core.model.createTab({ url: ${JSON.stringify(page('Child'))}, parentId: parent.id, activate: false })
    return { parent: parent.id, child: child.id }
  }`)
  await ev(`(w, core) => core.archiveNow([${JSON.stringify(ids.child)}])`)
  const archived = await ev<{ id: string; parentId?: string }[]>('(w, core) => core.listArchive("")')
  const rec = archived.find((a) => a.parentId === ids.parent)
  expect(rec).toBeTruthy()
  await ev(`(w, core) => core.restoreArchived([${JSON.stringify(rec!.id)}])`)
  expect(await ev<string | null>(`(w, core) => core.model.tabs.find((t) => t.title === 'Child' || t.url === ${JSON.stringify(page('Child'))})?.parentId ?? null`)).toBe(ids.parent)
})
