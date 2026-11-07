/**
 * Phase 7b extension compatibility, with local fixture extensions (tests/fixtures/extensions) and a local server.
 * Fixtures are installed into the active Space's profile through the real extensions service (its fixture seam).
 * No Chrome Web Store, no live network. The real-1Password check is gated by LUMEN_E2E_CWS=1.
 */
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let base = ''
const reports: Record<string, string>[] = []
const SLOW_BUDGET_MS = 400

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.pathname === '/__report') {
      reports.push(Object.fromEntries(u.searchParams))
      res.writeHead(204, { 'access-control-allow-origin': '*' }).end()
      return
    }
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-expose-headers', 'x-ext-resp')
    if (u.pathname === '/echo-headers') {
      res.setHeader('content-type', 'application/json')
      return void res.end(JSON.stringify(req.headers))
    }
    if (u.pathname === '/auth-start') {
      res.writeHead(302, { location: `${u.searchParams.get('redirect')}?code=abc` }).end()
      return
    }
    if (u.pathname === '/hang') return // never answers: the auth window stays open
    if (u.pathname === '/needs-auth') {
      if (req.headers.authorization === `Basic ${Buffer.from('ext:secret').toString('base64')}`) return void res.setHeader('content-type', 'text/html').end('<title>authed</title>authed')
      res.writeHead(401, { 'www-authenticate': 'Basic realm="t"', 'content-type': 'text/html' }).end('denied')
      return
    }
    res.setHeader('content-type', u.pathname === '/start' || u.pathname === '/auth-page' ? 'text/html' : 'text/plain')
    res.end(u.pathname === '/start' || u.pathname === '/auth-page' ? '<title>Start</title>start' : `body:${u.pathname}`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const fx = mkdtempSync(join(tmpdir(), 'lumen-extfx-'))
  for (const name of ['wr2', 'wr3', 'top', 'api']) {
    const dest = join(fx, name)
    mkdirSync(dest, { recursive: true })
    cpSync(join(process.cwd(), 'tests/fixtures/extensions', name), dest, { recursive: true })
    writeFileSync(join(dest, 'config.js'), `self.CFG = { base: ${JSON.stringify(base)} }\n`)
  }
  app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      LUMEN_TEST: '1',
      LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-extcompat-')),
      LUMEN_START_URL: `${base}/start`,
      LUMEN_NATIVE_HOST_DIRS: mkdtempSync(join(tmpdir(), 'lumen-nmh-')),
      LUMEN_EXT_WR_BUDGET_MS: String(SLOW_BUDGET_MS),
    },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Start')
  // Install the fixtures through the real service (same path as a Web Store install, minus the download).
  const ids: Record<string, string> = { wr2: 'ieifikhdgnkphlnncedjjgeepanhfbgb', wr3: 'jdndjcgccfangglnokadobidpccmodfm', top: 'depbjcpdnjdpgckikmjpelcffcdakhfi', api: 'nbkbbpiacabdcnfkpfedjgnlcmgmpepd' }
  const map = Object.fromEntries(Object.entries(ids).map(([n, id]) => [id, join(fx, n)]))
  const results = await app.evaluate(async (_e, [map, ids]) => {
    const L = (globalThis as any).__lumen
    L.extensions.useFixtures(map)
    L.extensions.allowManifestV2ForTests(true) // wr2 is MV2 so blocking/ordering can be tested; real installs refuse MV2
    const pid = L.core.model.spaces.find((s: any) => !s.private).profileId
    const out: unknown[] = []
    for (const id of Object.values(ids as Record<string, string>)) out.push(await L.extensions.install(id, pid))
    return out
  }, [map, ids] as const)
  expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }])
  // The ad blocker is ON with a tiny offline list.
  await app.evaluate(() => (globalThis as any).__lumen.blocker.loadFilters('/ads/'))
})
test.afterAll(async () => {
  await app?.close()
  server?.close()
})

const page = <T>(js: string) => app.evaluate((_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src), js) as Promise<T>
const go = (url: string) => app.evaluate(async (_e, u) => (globalThis as any).__lumen.focused().activeLive().wc.loadURL(u), url)
const extId = (name: string) =>
  app.evaluate((_e, n) => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    return wc.session.extensions.getAllExtensions().find((x: any) => x.name === n)?.id as string
  }, `Lumen fixture ${name}`)
/** Run JS in an extension page (hidden WebContentsView in the active Space's session). */
const inExt = <T>(name: string, code: string) =>
  app.evaluate(
    async ({ WebContentsView }, a) => {
      const wc = (globalThis as any).__lumen.focused().activeLive().wc
      const id = wc.session.extensions.getAllExtensions().find((x: any) => x.name === `Lumen fixture ${a.name}`).id
      const v = new WebContentsView({ webPreferences: { session: wc.session, sandbox: true, contextIsolation: true } })
      try {
        await v.webContents.loadURL(`chrome-extension://${id}/page.html`)
        return await v.webContents.executeJavaScript(a.code)
      } finally {
        v.webContents.close()
      }
    },
    { name, code },
  ) as Promise<T>
const fetchAll = (paths: string[]) =>
  page<string[]>(`Promise.all(${JSON.stringify(paths.map((p) => base + p))}.map((u) => fetch(u, { cache: 'no-store' }).then((r) => r.status + ':' + (r.headers.get('x-ext-resp') ?? '')).catch(() => 'ERR')))`)

test('the fixtures loaded into the Space session', async () => {
  for (const n of ['wr2', 'wr3', 'top', 'api']) expect(await extId(n), n).toMatch(/^[a-p]{32}$/)
})

test('MV3 worker reading chrome.windows.WINDOW_ID_NONE at top level starts', async () => {
  await expect.poll(() => reports.find((r) => r.kind === 'top')?.none, { timeout: 15_000 }).toBe('-1')
  expect(reports.find((r) => r.kind === 'top')?.tabNone).toBe('-1')
  expect(reports.find((r) => r.kind === 'top')?.browserNone).toBe('-1') // the native `browser` alias (webextension-polyfill)
})

test('webRequest (MV2 blocking): observe, cancel, redirect, with the ad blocker ON', async () => {
  await go(`${base}/start`)
  const r = await fetchAll(['/ok', '/ext-block', '/ads/ad.js', '/redir-src', '/to-ad'])
  expect(r[0]).toBe('200:')
  expect(r[1]).toBe('ERR') // extension cancel
  expect(r[2]).toBe('ERR') // ad blocker alone still blocks
  expect(r[3]).toBe('200:') // redirect honoured (body checked below)
  expect(r[4]).toBe('ERR') // extension redirect onto an ad-blocked URL is cancelled
  const body = await page<string>(`fetch(${JSON.stringify(base + '/redir-src')}, { cache: 'no-store' }).then((r) => r.text())`)
  expect(body).toBe('body:/redir-dst')
  await expect.poll(() => reports.some((x) => x.kind === 'before' && x.url!.endsWith('/ok'))).toBe(true)
  await expect.poll(() => reports.some((x) => x.kind === 'completed' && x.url!.endsWith('/ok') && x.status === '200')).toBe(true)
  await expect.poll(() => reports.some((x) => x.kind === 'error' && x.url!.endsWith('/ext-block'))).toBe(true)
})

test('webRequest modifies headers, but Lumen identity headers win over an extension rewriting UA and Sec-CH-UA', async () => {
  const j = await page<{ h: Record<string, string>; resp: string | null; ua: string }>(
    `fetch(${JSON.stringify(base + '/echo-headers')}, { cache: 'no-store' }).then(async (r) => ({ h: await r.json(), resp: r.headers.get('x-ext-resp'), ua: navigator.userAgent }))`,
  )
  expect(j.h['x-ext']).toBe('yes') // the extension's own header edit applied
  expect(j.resp).toBe('yes') // response header edit applied
  expect(j.h['user-agent']).toBe(j.ua)
  expect(j.h['user-agent']).not.toContain('EvilBot')
  expect(j.h['sec-ch-ua']).toContain('Google Chrome')
  expect(j.h['sec-ch-ua']).not.toContain('Evil')
})

test('a slow blocking extension cannot stall loading (time budget)', async () => {
  const t0 = Date.now()
  const r = await fetchAll(['/slow'])
  expect(r[0]).toBe('200:')
  expect(Date.now() - t0).toBeLessThan(10_000)
})

test('webRequest (MV3 service worker): observes; blocking is not honoured', async () => {
  await fetchAll(['/mv3-block', '/seen-by-sw'])
  const r = await fetchAll(['/mv3-block'])
  expect(r[0]).toBe('200:')
  await expect.poll(() => reports.some((x) => x.kind === 'sw-before' && x.url!.endsWith('/seen-by-sw')), { timeout: 15_000 }).toBe(true)
  await expect.poll(() => reports.some((x) => x.kind === 'sw-completed' && x.url!.endsWith('/seen-by-sw')), { timeout: 15_000 }).toBe(true)
})

test('onAuthRequired: an extension supplies HTTP credentials', async () => {
  await go(`${base}/needs-auth`)
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().activeTab().title), { timeout: 15_000 }).toBe('authed')
  await go(`${base}/start`)
})

test('chrome.identity.launchWebAuthFlow resolves on the chromiumapp.org redirect', async () => {
  const id = await extId('api')
  const out = await inExt<{ redirect: string; url: string }>(
    'api',
    `(async () => { const redirect = chrome.identity.getRedirectURL('cb'); const url = await chrome.identity.launchWebAuthFlow({ interactive: true, url: ${JSON.stringify(base)} + '/auth-start?redirect=' + encodeURIComponent(redirect) }); return { redirect, url } })()`,
  )
  expect(out.redirect).toBe(`https://${id}.chromiumapp.org/cb`)
  expect(out.url).toBe(`https://${id}.chromiumapp.org/cb?code=abc`)
})

test('launchWebAuthFlow rejects when non-interactive and when the user closes the window', async () => {
  const ni = await inExt<string>('api', `chrome.identity.launchWebAuthFlow({ interactive: false, url: ${JSON.stringify(base)} + '/auth-page' }).then(() => 'resolved', (e) => e.message)`)
  expect(ni).toBe('User interaction required.')
  const closed = inExt<string>('api', `chrome.identity.launchWebAuthFlow({ interactive: true, url: ${JSON.stringify(base)} + '/hang' }).then(() => 'resolved', (e) => e.message)`)
  await expect
    .poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.getTitle() === 'Sign in').length), { timeout: 10_000 })
    .toBe(1)
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().find((w) => w.getTitle() === 'Sign in')!.close())
  expect(await closed).toBe('The user did not approve access.')
})

test('chrome.permissions.request shows a prompt in the overlay; Deny then Allow via extensions:respondPermission', async () => {
  await app.evaluate(() =>
    (globalThis as any).__lumen.focused().overlay.webContents.executeJavaScript(
      `window.__prompts = []; window.browserAPI.on('extensions:permissionPrompt', (p) => window.__prompts.push(p)); 1`,
    ),
  )
  const prompts = () => app.evaluate(() => (globalThis as any).__lumen.focused().overlay.webContents.executeJavaScript('window.__prompts') as Promise<any[]>)
  const respond = (requestId: string, allow: boolean) =>
    app.evaluate((_e, a) => (globalThis as any).__lumen.focused().chrome.webContents.executeJavaScript(`window.browserAPI.invoke('extensions:respondPermission', ${JSON.stringify(a)})`), { requestId, allow })

  const denied = inExt<boolean>('api', `chrome.permissions.request({ permissions: ['bookmarks'] })`)
  await expect.poll(async () => (await prompts()).filter((p) => p).length, { timeout: 10_000 }).toBe(1)
  const p1 = (await prompts()).find((p) => p)
  expect(p1.kind).toBe('runtime')
  expect(p1.extension.name).toBe('Lumen fixture api')
  expect(p1.permissions).toEqual(['Read and change your bookmarks'])
  await respond(p1.requestId, false)
  expect(await denied).toBe(false)

  const allowed = inExt<boolean>('api', `chrome.permissions.request({ permissions: ['bookmarks'] })`)
  await expect.poll(async () => (await prompts()).filter((p) => p).length, { timeout: 10_000 }).toBe(2)
  const p2 = (await prompts()).filter((p) => p)[1]
  await respond(p2.requestId, true)
  expect(await allowed).toBe(true)
})

test('native messaging: a missing host fires onDisconnect with lastError, and sendNativeMessage reports it', async () => {
  const r = await inExt<{ port: string | null; send: string | null }>(
    'api',
    `(async () => {
      const port = await new Promise((resolve) => { const p = chrome.runtime.connectNative('com.lumen.missing'); p.onDisconnect.addListener(() => resolve(chrome.runtime.lastError?.message ?? null)) })
      const send = await new Promise((resolve) => chrome.runtime.sendNativeMessage('com.lumen.missing', { a: 1 }, () => resolve(chrome.runtime.lastError?.message ?? null)))
      return { port, send }
    })()`,
  )
  expect(r.port).toBe('Specified native messaging host not found.')
  expect(r.send).toBe('Specified native messaging host not found.')
})

test('chrome.fontSettings.getFontList lists system fonts; sidePanel options round-trip', async () => {
  const r = await inExt<{ fonts: number; opts: { path?: string } }>(
    'api',
    `(async () => { const f = await chrome.fontSettings.getFontList(); await chrome.sidePanel.setOptions({ path: 'panel.html' }); return { fonts: f.length, opts: await chrome.sidePanel.getOptions({}) } })()`,
  )
  if (process.platform === 'darwin') expect(r.fonts).toBeGreaterThan(5)
  expect(r.opts.path).toBe('panel.html')
})

test('web pages in an extension-enabled Space see exactly the globals of a preload-less page (nothing leaks)', async () => {
  const LIST = 'Object.getOwnPropertyNames(window).sort()'
  const withExt = await page<string[]>(LIST)
  const bare: string[] = await app.evaluate(
    async ({ WebContentsView }, [url, list]) => {
      const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition: 'baseline-no-preload-ext' } })
      await v.webContents.loadURL(url)
      const names = await v.webContents.executeJavaScript(list)
      v.webContents.close()
      return names
    },
    [`${base}/start`, LIST] as const,
  )
  expect(withExt.filter((k) => !bare.includes(k))).toEqual([])
  expect(await page<string>('typeof window.lumenCompatPre + typeof window.lumenCompatPost + typeof window.electron + typeof chrome.identity')).toBe('undefinedundefinedundefinedundefined')
})

test('chrome.sidePanel.open shows the extension page in the right panel (in the extension session)', async () => {
  const id = await extId('api')
  await inExt('api', `chrome.sidePanel.open({})`)
  const defs = await app.evaluate(() => (globalThis as any).__lumen.focused().panels.list())
  const d = defs.find((x: any) => x.partition)
  expect(d.url).toBe(`chrome-extension://${id}/panel.html`)
  expect(d.title).toBe('Lumen fixture api')
  // Panels persist, but this transient one must not.
  const saved = await app.evaluate(() => (globalThis as any).__lumen.core.db.kv.getRaw('panels'))
  expect((saved as any[]).some((x) => x.partition)).toBe(false)
})

// Real extensions from the Chrome Web Store: network, so opt-in (LUMEN_E2E_CWS=1).
test('real 1Password from the Web Store: its worker starts and the popup renders', async () => {
  test.skip(process.env.LUMEN_E2E_CWS !== '1', 'set LUMEN_E2E_CWS=1 (downloads from the Chrome Web Store)')
  test.setTimeout(120_000)
  const id = await app.evaluate(async () => {
    const wc = (globalThis as any).__lumen.focused().activeLive().wc
    const f = [...(globalThis as any).__lumenExt.values()].find((x: any) => x.session === wc.session)
    return f.installFromStore('aeblfdkhhhdcdjpifhhbdiojplfjncoa') as Promise<string>
  })
  expect(id).toBe('aeblfdkhhhdcdjpifhhbdiojplfjncoa')
  const popup = await app.evaluate(
    async ({ WebContentsView }, extension) => {
      const wc = (globalThis as any).__lumen.focused().activeLive().wc
      const ext = wc.session.extensions.getExtension(extension)
      const path = ext.manifest.action?.default_popup ?? ext.manifest.browser_action?.default_popup
      await new Promise((r) => setTimeout(r, 4000)) // let the worker start
      const v = new WebContentsView({ webPreferences: { session: wc.session, sandbox: true, contextIsolation: true } })
      try {
        await v.webContents.loadURL(`chrome-extension://${extension}/${path}`)
        await new Promise((r) => setTimeout(r, 4000))
        return await v.webContents.executeJavaScript('({ kids: document.body.querySelectorAll("*").length, text: document.body.innerText.length })')
      } finally {
        v.webContents.close()
      }
    },
    id,
  )
  expect(popup.kids).toBeGreaterThan(5)
})
