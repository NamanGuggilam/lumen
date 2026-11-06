import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let app: ElectronApplication
const page = `data:text/html,${encodeURIComponent('<title>Home</title>home')}`

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-inbox-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Home')
})
test.afterAll(async () => {
  await app?.close()
})

test('a link opened from another app lands in the Inbox and the Inbox becomes active', async () => {
  // What macOS does when Lumen is the default browser and you click a link in Mail.
  await app.evaluate(({ app }) => app.emit('open-url', { preventDefault() {} }, 'https://example.com/from-mail'))
  const state = await app.evaluate(() => {
    const L = (globalThis as any).__lumen
    const s = L.focused().snapshot()
    const inbox = s.spaces.find((x: any) => x.kind === 'inbox')
    return { inboxId: inbox?.id, active: s.activeSpaceId, inInbox: s.tabs.filter((t: any) => t.spaceId === inbox?.id).map((t: any) => t.url) }
  })
  expect(state.active).toBe(state.inboxId)
  expect(state.inInbox).toContain('https://example.com/from-mail')
})

test('non-web URLs from other apps are ignored', async () => {
  const before = await app.evaluate(() => (globalThis as any).__lumen.core.model.tabs.length)
  await app.evaluate(({ app }) => app.emit('open-url', { preventDefault() {} }, 'file:///etc/passwd'))
  expect(await app.evaluate(() => (globalThis as any).__lumen.core.model.tabs.length)).toBe(before)
})
