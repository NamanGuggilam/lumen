/**
 * Clean Google sign-in: the takeover never loads accounts.google.com in the tab, runs in a bare
 * session (not a Lumen-configured web session, no browserAPI), copies cookies into the tab's
 * profile session, then returns the tab to the destination. No live Google traffic: the entry
 * check is exercised with a renderer-initiated navigation that is cancelled before any request,
 * and the cookie copy runs against a local server.
 */
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

let app: ElectronApplication
let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/login')) {
      res.writeHead(200, { 'Set-Cookie': 'SID=fake-session; Path=/; Max-Age=3600', 'Content-Type': 'text/html' })
      return res.end('<title>Login</title>ok')
    }
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>Home</title>home')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-signin-')), LUMEN_START_URL: `${base}/home` } })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.url ?? ''), { timeout: 20_000 }).toContain('/home')
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

test('a link to Google sign-in is taken over: the tab never navigates, a bare view opens', async () => {
  // Turn the takeover on but make sure nothing reaches Google: intercept the bare view's load.
  await app.evaluate(() => {
    const s = (globalThis as any).__lumen.focused().signIn()
    ;(globalThis as any).__signinOpened = []
    s.open = (_id: string, url: string) => (globalThis as any).__signinOpened.push(url)
  })
  await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(`location.href = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmail.google.com%2F'; 1`))
  await expect.poll(() => app.evaluate(() => (globalThis as any).__signinOpened)).toHaveLength(1)
  expect(await app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.getURL())).toContain('/home')
})

test('bare session: own session, no session preloads; cookies copy into the profile and the tab returns', async () => {
  const r = await app.evaluate(async (_e, url) => {
    const w = (globalThis as any).__lumen.focused()
    const s = w.signIn()
    delete s.open // restore the prototype method
    const tabId = w.core.model.activeTabId
    s.open(tabId, url)
    const wc = s.webContents()
    return { sameSession: wc.session === w.activeLive().wc.session, preload: wc.session.getPreloadScripts().length }
  }, `${base}/login?continue=x`)
  expect(r.sameSession).toBe(false)
  expect(r.preload).toBe(0)
  // /login sets SID and counts as "finished" (not an accounts.* hop): cookies copied, view removed, tab navigated.
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().signIn().activeTabId)).toBe(null)
  const cookies = await app.evaluate(async () => (await (globalThis as any).__lumen.focused().activeLive().wc.session.cookies.get({ name: 'SID' })).map((c: any) => c.value))
  expect(cookies).toContain('fake-session')
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().activeLive().wc.getURL())).toContain('/login')
})
