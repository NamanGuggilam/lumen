import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Google sign-in compatibility (network test: loads example.com and accounts.google.com).
 * Never attempts a login — only checks what the browser presents.
 */
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-ua-')), LUMEN_START_URL: 'about:blank' },
  })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.activeLive()), { timeout: 20_000 }).toBe(true)
  // Record the User-Agent / client-hint headers actually sent to Google (observer only; doesn't alter requests).
  await app.evaluate(() => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    ;(globalThis as any).__sent = []
    wc.session.webRequest.onSendHeaders({ urls: ['*://accounts.google.com/*'] }, (d: any) =>
      (globalThis as any).__sent.push({ url: d.url, h: d.requestHeaders }),
    )
  })
})
test.afterAll(async () => {
  await app?.close()
})

const navigate = (url: string) =>
  app.evaluate(async (_e, u) => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    await wc.loadURL(u).catch(() => {}) // Google may redirect; aborted (-3) loads are fine
  }, url)
const pageUA = () => app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript('navigator.userAgent'))
const sentToGoogle = () => app.evaluate(() => (globalThis as any).__sent as { url: string; h: Record<string, string> }[])

test('normal pages: a plain Chrome UA with no Electron/Lumen token, in JS and in the session', async () => {
  await navigate('https://example.com/')
  const ua = await pageUA()
  expect(ua).toMatch(/Chrome\/\d+/)
  expect(ua).not.toMatch(/electron|lumen/i)
  const sessionUA = await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.session.getUserAgent())
  expect(sessionUA).not.toMatch(/electron|lumen/i)
  const brands = await app.evaluate(() =>
    (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript('JSON.stringify(navigator.userAgentData?.brands ?? [])'),
  )
  expect(brands).not.toMatch(/electron/i)
})

test('accounts.google.com: Firefox in both navigator.userAgent and the request header, no Sec-CH-UA', async () => {
  await navigate('https://accounts.google.com/')
  await expect.poll(pageUA, { timeout: 15_000 }).toMatch(/Firefox\/\d+/)
  expect(await pageUA()).not.toMatch(/Chrome|Electron/)
  const sent = await sentToGoogle()
  expect(sent.length).toBeGreaterThan(0)
  for (const r of sent) {
    const ua = Object.entries(r.h).find(([k]) => k.toLowerCase() === 'user-agent')?.[1]
    expect(ua, r.url).toMatch(/Firefox\//)
    expect(Object.keys(r.h).filter((k) => /^sec-ch-ua/i.test(k)), r.url).toEqual([])
  }
})

test('leaving Google restores the Chrome UA', async () => {
  await navigate('https://example.com/')
  const ua = await pageUA()
  expect(ua).toMatch(/Chrome\//)
  expect(ua).not.toMatch(/Firefox/)
})

test('setting off: Google gets the normal Chrome UA', async () => {
  await app.evaluate(() => (globalThis as any).__lumen.core.setSettings({ advanced: { googleSignInCompat: false } }))
  await navigate('https://accounts.google.com/')
  await expect.poll(pageUA, { timeout: 15_000 }).toMatch(/Chrome\//)
  await app.evaluate(() => (globalThis as any).__lumen.core.setSettings({ advanced: { googleSignInCompat: true } }))
})
