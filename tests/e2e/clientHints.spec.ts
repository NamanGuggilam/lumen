/**
 * Every web page presents as Google Chrome, and the request side agrees with the JS side:
 * UA string, Sec-CH-UA / -Mobile / -Platform on every request (navigations included), high-entropy
 * hints only after Accept-CH and only same-origin, all equal to navigator.userAgentData.
 * Local server only (no Google traffic); google.com / accounts.google.com are in google.spec.ts.
 */
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let base = '' // http://127.0.0.1:<port> (a potentially trustworthy origin, like https)
let other = '' // http://localhost:<port>: same server, different origin
const seen: { path: string; host: string; h: IncomingHttpHeaders }[] = []
const ACCEPT_CH = 'Sec-CH-UA-Full-Version-List, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Model'

test.beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url ?? '', host: req.headers.host ?? '', h: req.headers })
    if (req.url?.startsWith('/opt-in')) res.setHeader('Accept-CH', ACCEPT_CH)
    res.setHeader('content-type', 'text/html')
    res.setHeader('access-control-allow-origin', '*')
    res.end('<title>Hints</title>ok')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  base = `http://127.0.0.1:${port}`
  other = `http://localhost:${port}`
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-hints-')), LUMEN_START_URL: `${base}/start` },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Hints')
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const page = <T>(js: string) => app.evaluate((_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src), js) as Promise<T>
const go = (url: string) => app.evaluate(async (_e, u) => (globalThis as any).__lumen.focused().activeLive().wc.loadURL(u), url)
const last = (path: string) => [...seen].reverse().find((r) => r.path.startsWith(path))!.h
const fmt = (l: { brand: string; version: string }[]) => l.map((b) => `"${b.brand}";v="${b.version}"`).join(', ')
const js = () =>
  page<any>(`(async () => ({
    ua: navigator.userAgent, platform: navigator.platform, brands: navigator.userAgentData.brands, mobile: navigator.userAgentData.mobile,
    uaPlatform: navigator.userAgentData.platform,
    he: await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'platformVersion', 'architecture', 'bitness', 'model']),
    native: Object.prototype.toString.call(navigator.userAgentData),
  }))()`)

test('a navigation carries Chrome low-entropy hints that match navigator.userAgentData, and no high-entropy ones', async () => {
  const j = await js()
  const h = last('/start')
  expect(j.native).toBe('[object NavigatorUAData]')
  expect(j.brands.map((b: any) => b.brand)).toEqual(expect.arrayContaining(['Chromium', 'Google Chrome']))
  expect(h['sec-ch-ua']).toBe(fmt(j.brands))
  expect(h['sec-ch-ua-mobile']).toBe('?0')
  expect(j.mobile).toBe(false)
  expect(h['sec-ch-ua-platform']).toBe(`"${j.uaPlatform}"`)
  expect(h['user-agent']).toBe(j.ua)
  expect(j.ua).toMatch(/Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/)
  expect(j.ua).not.toMatch(/Electron|Lumen/i)
  if (process.platform === 'darwin') {
    expect(j.uaPlatform).toBe('macOS')
    expect(j.platform).toBe('MacIntel')
    expect(j.ua).toContain('Macintosh; Intel Mac OS X 10_15_7')
  }
  for (const k of ['sec-ch-ua-full-version-list', 'sec-ch-ua-platform-version', 'sec-ch-ua-arch']) expect(h[k], k).toBeUndefined()
})

test('after Accept-CH, the next navigation and same-origin subresources carry exactly the requested high-entropy hints', async () => {
  await go(`${base}/opt-in`)
  await go(`${base}/after`)
  await page(`fetch('/sub', { cache: 'no-store' }).then(() => 1)`)
  await page(`fetch('${other}/xorigin', { cache: 'no-store' }).then(() => 1)`)
  await expect.poll(() => seen.some((r) => r.path.startsWith('/xorigin'))).toBe(true)
  const j = await js()
  for (const path of ['/after', '/sub']) {
    const h = last(path)
    expect(h['sec-ch-ua-full-version-list'], path).toBe(fmt(j.he.fullVersionList))
    expect(h['sec-ch-ua-platform-version'], path).toBe(`"${j.he.platformVersion}"`)
    expect(h['sec-ch-ua-arch'], path).toBe(`"${j.he.architecture}"`)
    expect(h['sec-ch-ua-bitness'], path).toBe(`"${j.he.bitness}"`)
    expect(h['sec-ch-ua-model'], path).toBe(`"${j.he.model}"`)
    expect(h['sec-ch-ua-wow64'], path).toBeUndefined() // not requested
    expect(h['sec-ch-ua'], path).toBe(fmt(j.brands))
  }
  // Cross-origin: low-entropy only (Chrome's default delegation is same-origin).
  const x = last('/xorigin')
  expect(x['sec-ch-ua']).toBe(fmt(j.brands))
  expect(x['sec-ch-ua-full-version-list']).toBeUndefined()
})

test('browser-initiated requests (favicon) use the same Chrome brands', async () => {
  await expect.poll(() => seen.some((r) => r.path === '/favicon.ico')).toBe(true)
  const j = await js()
  expect(last('/favicon.ico')['sec-ch-ua']).toBe(fmt(j.brands))
})

test('the Chrome identity does not expose automation through Lumen (no extra globals)', async () => {
  // navigator.webdriver is true under Playwright's own launcher; google.spec.ts checks it false under a normal launch.
  expect(await page<string[]>(`Object.getOwnPropertyNames(window).filter((k) => /cdc_|\\$cdc|webdriver|__lumen|electron|ipc/i.test(k))`)).toEqual([])
})

test('the identity survives a renderer crash and reload', async () => {
  await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.forcefullyCrashRenderer())
  await new Promise((r) => setTimeout(r, 500))
  await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.reload())
  await expect.poll(() => page<string>('document.title').catch(() => ''), { timeout: 15_000 }).toBe('Hints')
  const j = await js()
  expect(j.brands.map((b: any) => b.brand)).toContain('Google Chrome')
  expect(last('/after')['sec-ch-ua']).toBe(fmt(j.brands))
})
