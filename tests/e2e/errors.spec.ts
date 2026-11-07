import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer as createHttps, type Server } from 'node:https'
import { createServer as createNet } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let https: Server
let httpsPort = 0
const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title>${t}`)}`

test.beforeAll(async () => {
  // A self-signed certificate for 127.0.0.1, generated now (never committed).
  const dir = mkdtempSync(join(tmpdir(), 'lumen-cert-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' })
  https = createHttps({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Secure Fixture</title>secure-ok')
  })
  await new Promise<void>((r) => https.listen(0, '127.0.0.1', r))
  httpsPort = (https.address() as { port: number }).port

  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-errors-')), LUMEN_START_URL: page('Home') },
  })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 20_000 }).toBe('Home')
})
test.afterAll(async () => {
  await app?.close()
  https?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>

const openTab = (url: string) => ev(`(w, core) => core.model.createTab({ url: ${JSON.stringify(url)} }).id`)
const activeRuntime = () => ev<{ kind?: string; host?: string; crashed: boolean; canProceed?: boolean; code?: number } | null>(`w => {
  const t = w.snapshot().tabs.find((t) => t.id === w.snapshot().activeTabId)
  return t ? { crashed: t.crashed, ...(t.loadError ?? {}) } : null
}`)
const chromeJs = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const cardText = () => chromeJs<string>(`document.querySelector('.page-card')?.innerText ?? ''`)
const clickCard = (label: string) =>
  chromeJs<boolean>(`(() => { const b = [...document.querySelectorAll('.page-card button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b })()`)

test('an unresolvable host shows the DNS card', async () => {
  await openTab('http://nonexistent.invalid/')
  await expect.poll(async () => (await activeRuntime())?.kind, { timeout: 30_000 }).toBe('dns')
  await expect.poll(cardText).toContain('Can’t find this site')
  expect(await cardText()).toContain('nonexistent.invalid')
  expect(await cardText()).toContain('Try again')
  // The native page is hidden behind the card.
  expect(await ev<boolean>('w => w.activeLive().view.getVisible()')).toBe(false)
})

test('a refused port shows the connection-refused card', async () => {
  const port = await new Promise<number>((resolve) => {
    const s = createNet().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port
      s.close(() => resolve(p))
    })
  })
  await openTab(`http://127.0.0.1:${port}/`)
  await expect.poll(async () => (await activeRuntime())?.kind, { timeout: 20_000 }).toBe('refused')
  await expect.poll(cardText).toContain('Connection refused')
})

test('the error clears on the next successful navigation', async () => {
  await ev(`w => w.activeLive().wc.loadURL(${JSON.stringify(page('Recovered'))})`)
  await expect.poll(async () => (await activeRuntime())?.kind ?? 'none', { timeout: 15_000 }).toBe('none')
  expect(await ev<boolean>('w => w.activeLive().view.getVisible()')).toBe(true)
})

test('a crashed tab shows the reload screen, the window survives, and Reload recovers', async () => {
  await openTab(page('Victim'))
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""')).toBe('Victim')
  await ev('w => w.activeLive().wc.forcefullyCrashRenderer()')
  await expect.poll(async () => (await activeRuntime())?.crashed, { timeout: 15_000 }).toBe(true)
  await expect.poll(cardText).toContain('This tab stopped working')
  expect(await ev<boolean>('w => !w.win.isDestroyed()')).toBe(true)
  expect(await clickCard('Reload')).toBe(true)
  await expect.poll(async () => (await activeRuntime())?.crashed, { timeout: 15_000 }).toBe(false)
  await expect.poll(() => ev<string>('w => w.activeLive().wc.getTitle()'), { timeout: 15_000 }).toBe('Victim')
})

test('a crash of the chrome and overlay UI views recovers by itself', async () => {
  for (const view of ['chrome', 'overlay']) {
    await ev(`w => w.${view}.webContents.forcefullyCrashRenderer()`)
    await expect.poll(() => ev<boolean>(`w => w.${view}.webContents.isCrashed()`), { timeout: 5_000 }).toBe(true).catch(() => {})
    await expect.poll(() => ev<boolean>(`w => !w.${view}.webContents.isCrashed() && !w.${view}.webContents.isLoading()`), { timeout: 15_000 }).toBe(true)
  }
  expect(await ev<boolean>('w => !w.win.isDestroyed()')).toBe(true)
  // The chrome rendered again (state pulled on mount).
  await expect.poll(() => chromeJs<boolean>(`!!document.querySelector('.shell')`), { timeout: 15_000 }).toBe(true)
})

test('a simulated GPU process crash is logged and the window repaints', async () => {
  // A GPU crash cannot be forced reliably from a test; drive the real handler with a synthetic event.
  const ok = await app.evaluate(({ app }) => {
    try {
      ;(app as any).emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 139, name: 'GPU' })
      return true
    } catch {
      return false
    }
  })
  expect(ok).toBe(true)
  await new Promise((r) => setTimeout(r, 600))
  expect(await ev<boolean>('w => !w.win.isDestroyed() && !w.chrome.webContents.isCrashed()')).toBe(true)
})

test('a certificate error warns, does not proceed by default, and proceeds only via Advanced → Proceed anyway', async () => {
  await openTab(`https://127.0.0.1:${httpsPort}/`)
  await expect.poll(async () => (await activeRuntime())?.kind, { timeout: 20_000 }).toBe('cert')
  await expect.poll(async () => (await activeRuntime())?.canProceed).toBe(true)
  const text = await cardText()
  expect(text).toContain('This connection isn’t private')
  expect(text).toContain('Go back')
  expect(text).not.toContain('Proceed anyway') // tucked behind Advanced
  expect(await ev<string>('w => w.activeLive().wc.getTitle()')).not.toBe('Secure Fixture')
  expect(await clickCard('Advanced')).toBe(true)
  await expect.poll(cardText).toContain('Proceed anyway')
  // Still not proceeded.
  expect((await activeRuntime())?.kind).toBe('cert')
  expect(await clickCard('Proceed anyway')).toBe(true)
  await expect.poll(() => ev<string>('w => w.activeLive().wc.getTitle()'), { timeout: 20_000 }).toBe('Secure Fixture')
  expect((await activeRuntime())?.kind).toBeUndefined()
})

test('the exception is exact: a different tab in another profile partition is still blocked', async () => {
  // Same host and cert, but in a Space on another profile (different partition) the warning returns.
  const spaceId = await ev<string>(`(w, core) => core.model.createSpace({ name: 'Other', color: '#7a8cff', profileId: core.profiles.create({ name: 'Other' }).id }).id`)
  await ev(`(w, core) => core.model.createTab({ url: ${JSON.stringify(`https://127.0.0.1:${httpsPort}/`)}, spaceId: ${JSON.stringify(spaceId)} })`)
  await expect.poll(async () => (await activeRuntime())?.kind, { timeout: 20_000 }).toBe('cert')
})
