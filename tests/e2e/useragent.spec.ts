import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

/**
 * One consistent client identity: Lumen reports Chrome (never Electron/Lumen, never Firefox) in the
 * request User-Agent, Sec-CH-UA* headers and navigator.userAgent / userAgentData, on every site.
 * No network: a local server records the headers it receives.
 */
test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let base = ''
const seen: Record<string, string | string[] | undefined>[] = []

test.beforeAll(async () => {
  server = createServer((q, r) => {
    seen.push(q.headers)
    r.setHeader('content-type', 'text/html')
    r.end('<!doctype html><title>ua</title>')
  })
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  app = await launchLumen({ userData: freshUserData('lumen-ua-'), startUrl: 'about:blank' })
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.activeLive()), { timeout: 20_000 }).toBe(true)
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const navigate = (url: string) =>
  app.evaluate(async (_e, u) => {
    await (globalThis as any).__lumen.focused().activeLive().wc.loadURL(u)
  }, url)
const js = <T>(src: string) => app.evaluate((_e, s) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(s), src) as Promise<T>

test('a plain Chrome UA with no Electron/Lumen/Firefox token, in JS and in the session', async () => {
  await navigate(base)
  const ua = await js<string>('navigator.userAgent')
  expect(ua).toMatch(/Chrome\/\d+/)
  expect(ua).not.toMatch(/electron|lumen|firefox/i)
  const sessionUA = await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.session.getUserAgent())
  expect(sessionUA).not.toMatch(/electron|lumen/i)
  expect(await js<string>('JSON.stringify(navigator.userAgentData?.brands ?? [])')).not.toMatch(/electron/i)
})

test('request headers and navigator agree: Google Chrome brands, no Electron', async () => {
  seen.length = 0
  await navigate(base)
  const h = seen[0]!
  expect(h['user-agent']).toMatch(/Chrome\/\d+\.0\.0\.0 Safari/)
  expect(h['sec-ch-ua']).toMatch(/"Google Chrome";v="\d+"/)
  expect(String(h['sec-ch-ua'])).not.toMatch(/electron/i)
  expect(h['sec-ch-ua-platform']).toBeTruthy()
  expect(await js<string>('navigator.userAgent')).toBe(h['user-agent'])
  expect(JSON.parse(await js<string>('JSON.stringify(navigator.userAgentData.brands.map(b => b.brand))'))).toContain('Google Chrome')
})
