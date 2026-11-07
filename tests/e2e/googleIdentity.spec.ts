import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Google sign-in identity injection. No network: https://accounts.google.com (and look-alikes) are
 * served by a test-only session.protocol.handle('https') returning a blank page; nothing is typed.
 */
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let localUrl = ''

test.beforeAll(async () => {
  server = createServer((_q, r) => {
    r.setHeader('content-type', 'text/html')
    r.end('<!doctype html><title>local</title>')
  })
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res))
  localUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-gid-')), LUMEN_START_URL: 'about:blank' },
  })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.activeLive()), { timeout: 20_000 }).toBe(true)
  await app.evaluate(({ net }) => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    wc.session.protocol.handle('https', (req: Request) =>
      /^(accounts\.google\.com|myaccount\.google\.com|accounts\.google\.com\.evil\.com|www\.google\.com)$/.test(new URL(req.url).hostname)
        ? new Response('<!doctype html><title>fake</title>', { headers: { 'content-type': 'text/html' } })
        : net.fetch(req, { bypassCustomProtocolHandlers: true }),
    )
  })
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const setMode = (patch: Record<string, unknown>) =>
  app.evaluate((_e, p) => (globalThis as any).__lumen.core.setSettings({ advanced: p }), patch)
const go = (url: string) =>
  app.evaluate(async (_e, u) => {
    await (globalThis as any).__lumen.focused().activeLive().wc.loadURL(u)
  }, url)
const probe = () =>
  app.evaluate(async () => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    return wc.executeJavaScript(`(async () => {
      const d = navigator.userAgentData
      const he = d ? await d.getHighEntropyValues(['fullVersionList','platformVersion','architecture','model','uaFullVersion']) : null
      const g = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgentData')
      return {
        ua: navigator.userAgent, vendor: navigator.vendor, chrome: typeof window.chrome,
        hasUAD: !!d, brands: d ? d.brands.map((b) => b.brand + '/' + b.version) : null, mobile: d?.mobile, platform: d?.platform,
        fvl: he ? he.fullVersionList.map((b) => b.brand + '/' + b.version) : null, he,
        nativeGetter: !!g && /native code/.test(Function.prototype.toString.call(g.get)),
        extraGlobals: Object.getOwnPropertyNames(window).filter((k) => /lumen|ipc|electron|applyGoogle|googleIdentity/i.test(k)),
      }
    })()`)
  })

test('chrome mode (fallback): Chrome brands in JS, consistent with the real-Chrome header policy', async () => {
  await setMode({ googleSignInCompat: true, googleSignInMode: 'chrome' })
  await go('https://accounts.google.com/signin')
  const p = await probe()
  expect(p.hasUAD).toBe(true)
  expect(p.brands!.map((b: string) => b.split('/')[0]).sort()).toEqual(expect.arrayContaining(['Chromium', 'Google Chrome']))
  expect(p.brands!.some((b: string) => /electron/i.test(b))).toBe(false)
  expect(p.fvl!.map((b: string) => b.split('/')[0])).toEqual(p.brands!.map((b: string) => b.split('/')[0]))
  expect(p.mobile).toBe(false)
  expect(p.ua).toMatch(/Chrome\/\d+\.0\.0\.0 Safari/)
  expect(p.ua).not.toMatch(/electron|lumen|firefox/i)
  expect(p.chrome).toBe('object') // real Chrome has window.chrome: left alone
  expect(p.he.uaFullVersion).toBe(await app.evaluate(() => process.versions.chrome))
  expect(p.he.platformVersion).toBe(await app.evaluate(() => process.getSystemVersion()))
  expect(p.extraGlobals).toEqual([])
  expect(p.nativeGetter).toBe(true) // native NavigatorUAData from the Chrome identity, not a JS imitation
})

test('firefox mode: Firefox UA, no userAgentData, no window.chrome', async () => {
  await setMode({ googleSignInMode: 'firefox' })
  await go('https://accounts.google.com/signin')
  const p = await probe()
  expect(p.ua).toMatch(/Firefox\/\d+/)
  expect(p.hasUAD).toBe(false)
  expect(p.chrome).toBe('undefined')
  expect(p.vendor).toBe('')
  expect(p.extraGlobals).toEqual([])
})

test('compat off: nothing injected even on accounts.google.com', async () => {
  await setMode({ googleSignInCompat: false, googleSignInMode: 'chrome' })
  await go('https://accounts.google.com/signin')
  const p = await probe()
  // Nothing injected (native getter, no globals); every page's native identity is Google Chrome anyway.
  expect(p.nativeGetter).toBe(true)
  expect(p.extraGlobals).toEqual([])
  expect(p.brands!.some((b: string) => /Google Chrome/.test(b))).toBe(true)
  await setMode({ googleSignInCompat: true })
})

for (const mode of ['chrome', 'firefox'] as const) {
  test(`never runs elsewhere (${mode} mode): local http page and look-alike hosts are untouched`, async () => {
    await setMode({ googleSignInMode: mode })
    for (const url of [localUrl, 'https://www.google.com/', 'https://myaccount.google.com/', 'https://accounts.google.com.evil.com/']) {
      await go(url)
      const p = await probe()
      expect(p.ua, url).toMatch(/Chrome\//)
      expect(p.ua, url).not.toMatch(/Firefox/)
      expect(p.nativeGetter, url).toBe(true) // the identity script never ran here
      expect(p.brands!.some((b: string) => /Google Chrome/.test(b)), url).toBe(true) // native Chrome identity (uaOverride.ts)
      expect(p.chrome, url).toBe('object')
      expect(p.vendor, url).toBe('Google Inc.')
      expect(p.extraGlobals, url).toEqual([])
    }
  })
}
