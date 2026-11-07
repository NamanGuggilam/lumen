/**
 * Google regression (2026-11-06): with Google sign-in compatibility on, any navigation that
 * redirected into accounts.google.com (signed-out Gmail, Classroom, Docs, and the Google results
 * that open them) was aborted (ERR_ABORTED) because the tab's user agent was switched mid-navigation.
 * These tests use the real network and real Google, driven over raw CDP so Google doesn't see an
 * automated browser (see helpers/cdp.ts).
 */
import { expect, test } from '@playwright/test'
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CdpApp, click, sleep, type Page } from './helpers/cdp'

/**
 * Google often answers a brand-new profile's search with its bot check (/sorry), and then the search test
 * skips. LUMEN_E2E_GOOGLE_PROFILE=<a Lumen userData dir> runs this spec on a throwaway COPY of that
 * profile (its Google cookies get past the check). The original is never touched.
 */
function profileEnv(): Record<string, string> {
  const src = process.env.LUMEN_E2E_GOOGLE_PROFILE
  if (!src) return {}
  const dst = join(mkdtempSync(join(tmpdir(), 'lumen-gprof-')), 'profile')
  cpSync(src, dst, { recursive: true, filter: (f) => !/Singleton(Lock|Socket|Cookie)$/.test(f) })
  return { LUMEN_USER_DATA: dst }
}

test.describe.configure({ mode: 'serial' })
let app: CdpApp
let ui: Page
let tab: Page
const META = 4 // CDP modifier bit for ⌘

test.beforeAll(async () => {
  app = await CdpApp.launch({ LUMEN_START_URL: 'https://www.google.com/', ...profileEnv() })
  ui = await app.ui()
  // Our own active tab (a copied profile restores other tabs; input only reaches the visible one).
  const MARK = 'https://www.google.com/?hl=en&lumen_e2e=1'
  await ui.ev(`window.browserAPI.invoke('tab:create', { url: ${JSON.stringify(MARK)} }).then(() => 1)`)
  await expect.poll(async () => (await app.targets()).some((t) => t.url.includes('lumen_e2e=1')), { timeout: 30_000 }).toBe(true)
  tab = await app.attach((u) => u.includes('lumen_e2e=1'))
  await tab.send('Page.enable')
  await tab.send('Network.enable')
})
test.afterAll(() => {
  tab?.close()
  ui?.close()
  app?.close()
})

/** '' while a navigation is in flight (evaluate can return nothing then), never a false positive. */
const href = async () => (await tab.ev<string>('location.href').catch(() => '')) ?? ''
/** Wait until the tab has really arrived somewhere matching `re`, then make sure it stays there. */
async function arrives(re: RegExp): Promise<void> {
  await expect.poll(href, { timeout: 20_000 }).toMatch(re)
  await sleep(2000) // an aborted navigation bounces back to the previous page; give it the chance to
  expect(await href()).toMatch(re)
}
const tabCount = () => ui.ev<number>(`window.browserAPI.invoke('state:get').then((s) => s.tabs.length)`)
const setSettings = (patch: object) => ui.ev(`window.browserAPI.invoke('settings:set', { patch: ${JSON.stringify(patch)} }).then(() => 1)`)
async function goto(url: string): Promise<void> {
  await tab.send('Page.navigate', { url })
  await expect.poll(async () => (await tab.ev<string>('document.readyState').catch(() => '')) === 'complete' && (await href()).startsWith('https://'), { timeout: 20_000 }).toBe(true)
}
/** Put a plain link on a page and click it for real, like clicking a result. */
async function clickLinkTo(url: string): Promise<void> {
  await tab.send('Page.navigate', { url: 'data:text/html,' + encodeURIComponent(`<a id=a href="${url}" style="font-size:48px">go</a>`) })
  await expect.poll(() => tab.ev<boolean>('!!document.getElementById("a")').catch(() => false)).toBe(true)
  const r = await tab.ev<{ x: number; y: number }>(`(() => { const b = document.getElementById('a').getBoundingClientRect(); return { x: b.x + 10, y: b.y + 10 } })()`)
  await click(tab, Math.round(r.x), Math.round(r.y))
}

test('google.com loads, and the page does not see an automated browser', async () => {
  await goto('https://www.google.com/')
  expect(await tab.ev('document.title')).toBe('Google')
  expect(await tab.ev('!!document.querySelector("[name=q]")')).toBe(true)
  expect(await tab.ev('navigator.webdriver')).toBe(false)
})

for (const mode of ['chrome', 'firefox'] as const) {
  test(`compat on (${mode}): a link that redirects through accounts.google.com is not aborted`, async () => {
    await setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: mode } })
    const aborted: string[] = []
    tab.on((d) => {
      if (d.method === 'Network.loadingFailed' && d.params.type === 'Document') aborted.push(d.params.errorText)
    })
    // Signed out, each of these redirects through accounts.google.com before landing. A redirect into the
    // sign-in pages is handed to the clean sign-in view (its own target, a bare session); the tab stays put
    // and loads the destination after sign-in. Anything else must arrive without an abort.
    for (const url of ['https://mail.google.com/', 'https://classroom.google.com/', 'https://docs.google.com/']) {
      aborted.length = 0
      await clickLinkTo(url)
      const signIn = async () => (await app.targets()).some((t) => t.type === 'page' && t.url.startsWith('https://accounts.google.com/'))
      await expect.poll(async () => (await signIn()) || /^https:\/\/[a-z.]*google\.com\//.test(await href()), { timeout: 20_000 }).toBe(true)
      if (!(await signIn())) {
        await arrives(/^https:\/\/[a-z.]*google\.com\//)
        expect(aborted, url).not.toContain('net::ERR_ABORTED')
      }
    }
  })
}

// Live Google SEARCHES only run with LUMEN_E2E_GOOGLE_PROFILE set (one search per run): repeated test searches
// are part of what gets a network bot-checked. Normal runs only load pages.
test('a search runs, and clicking a result navigates away (normal, ⌘ and middle click)', async () => {
  test.skip(!process.env.LUMEN_E2E_GOOGLE_PROFILE, 'live Google search: set LUMEN_E2E_GOOGLE_PROFILE to run it')
  await goto('https://www.google.com/search?q=wikipedia')
  test.skip((await href()).includes('/sorry/'), 'Google served its bot check to this network; cannot test results here')
  await expect.poll(() => tab.ev<number>('document.querySelectorAll("a h3").length'), { timeout: 15_000 }).toBeGreaterThan(2)
  const pts = await tab.ev<{ x: number; y: number }[]>(
    `[...document.querySelectorAll('a h3')].slice(0, 3).map((h) => { const r = h.getBoundingClientRect(); return { x: Math.round(r.x + 8), y: Math.round(r.y + r.height / 2) } })`,
  )
  const before = await tabCount()
  await click(tab, pts[1]!.x, pts[1]!.y, { modifiers: META })
  await expect.poll(tabCount, { timeout: 10_000 }).toBe(before + 1)
  expect(await href()).toContain('/search') // ⌘-click opens in the background
  await click(tab, pts[2]!.x, pts[2]!.y, { button: 'middle' })
  await expect.poll(tabCount, { timeout: 10_000 }).toBe(before + 2)
  await click(tab, pts[0]!.x, pts[0]!.y)
  await arrives(/^https:\/\/(?!www\.google\.com\/search)/)
})

for (const mode of ['firefox', 'chrome'] as const) {
  test(`accounts.google.com opens in the clean sign-in view (${mode}), never in the tab`, async () => {
    await setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: mode } })
    await goto('https://www.google.com/')
    await tab.ev(`location.href = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fwww.google.com%2F'; 1`)
    const view = await (async () => {
      for (let i = 0; i < 60; i++) {
        try {
          return await app.attach((u) => u.startsWith('https://accounts.google.com/'))
        } catch {
          await sleep(300)
        }
      }
      throw new Error('no clean sign-in view')
    })()
    await expect.poll(() => view.ev<string>('document.readyState').catch(() => ''), { timeout: 20_000 }).toBe('complete')
    expect(await href()).toMatch(/^https:\/\/www\.google\.com\//) // the tab stayed where it was
    await expect.poll(() => view.ev<string>('document.title').catch(() => ''), { timeout: 20_000 }).toMatch(/Sign in/i)
    expect(await view.ev<string>('typeof window.browserAPI')).toBe('undefined')
    expect(await view.ev<boolean>('navigator.webdriver')).toBe(false)
    if (mode === 'firefox') {
      expect(await view.ev<string>('navigator.userAgent')).toMatch(/Firefox\/\d+/)
      expect(await view.ev<string>('typeof window.chrome')).toBe('undefined')
      expect(await view.ev<boolean>('"userAgentData" in navigator')).toBe(false)
    } else {
      expect(await view.ev<string>('navigator.userAgent')).toMatch(/Chrome\/\d+\.0\.0\.0 Safari/)
    }
    view.close()
  })
}

test('the identity script stays on accounts.google.com (google.com gets only the native identity)', async () => {
  await setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: 'firefox' } })
  await goto('https://www.google.com/')
  // Firefox mode must not leak off accounts.google.com, and nothing is injected (native getter).
  expect(await tab.ev<string>('navigator.userAgent')).not.toMatch(/Firefox/)
  expect(await tab.ev<boolean>(`/native code/.test(Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgentData').get))`)).toBe(true)
  expect(await tab.ev<string>('Object.prototype.toString.call(navigator.userAgentData)')).toBe('[object NavigatorUAData]')
  await setSettings({ advanced: { googleSignInMode: 'chrome' } })
})

// ── client hints: request headers agree with navigator.userAgentData (page loads only, no searches) ──

/** Sent headers of the next main-document request (after Lumen's header pass), keyed lower case. */
function nextDocumentHeaders(): Promise<Record<string, string>> {
  return new Promise((resolve) => {
    let docId: string | null = null
    const early = new Map<string, Record<string, string>>()
    tab.on((d) => {
      if (d.method === 'Network.requestWillBeSent' && d.params.type === 'Document' && !docId) {
        docId = d.params.requestId
        if (early.has(docId!)) resolve(early.get(docId!)!)
      }
      if (d.method === 'Network.requestWillBeSentExtraInfo') {
        const h = Object.fromEntries(Object.entries(d.params.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
        if (d.params.requestId === docId) resolve(h)
        else early.set(d.params.requestId, h)
      }
    })
  })
}
const fmt = (l: { brand: string; version: string }[]) => l.map((b) => `"${b.brand}";v="${b.version}"`).join(', ')
const uaData = () =>
  tab.ev<any>(`(async () => ({ ua: navigator.userAgent, brands: navigator.userAgentData.brands, mobile: navigator.userAgentData.mobile, platform: navigator.userAgentData.platform,
    he: await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'platformVersion', 'architecture', 'bitness', 'model', 'wow64']),
    native: Object.prototype.toString.call(navigator.userAgentData) }))()`)

async function expectConsistent(url: string): Promise<void> {
  // Load twice: the first response's Accept-CH decides which high-entropy hints the second request carries.
  await goto(url)
  const pending = nextDocumentHeaders()
  await goto(url)
  const h = await pending
  const j = await uaData()
  expect(j.native).toBe('[object NavigatorUAData]')
  expect(j.brands.map((b: any) => b.brand)).toContain('Google Chrome')
  expect(h['user-agent']).toBe(j.ua)
  expect(h['sec-ch-ua']).toBe(fmt(j.brands))
  expect(h['sec-ch-ua-mobile']).toBe('?0')
  expect(h['sec-ch-ua-platform']).toBe(`"${j.platform}"`)
  // Whatever high-entropy hints Google asked for must equal the JS values.
  const he: Record<string, string> = {
    'sec-ch-ua-full-version-list': fmt(j.he.fullVersionList),
    'sec-ch-ua-platform-version': `"${j.he.platformVersion}"`,
    'sec-ch-ua-arch': `"${j.he.architecture}"`,
    'sec-ch-ua-bitness': `"${j.he.bitness}"`,
    'sec-ch-ua-model': `"${j.he.model}"`,
    'sec-ch-ua-wow64': j.he.wow64 ? '?1' : '?0',
  }
  const sent = Object.keys(he).filter((k) => h[k] !== undefined)
  for (const k of sent) expect(h[k], `${url} ${k}`).toBe(he[k])
  test.info().annotations.push({ type: 'high-entropy hints sent', description: `${url}: ${sent.join(', ') || 'none requested'}` })
}

test('google.com: request headers and navigator.userAgentData agree (Chrome on this OS)', async () => {
  await expectConsistent('https://www.google.com/')
})

test('accounts.google.com (mode A): request headers and navigator.userAgentData agree', async () => {
  await setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: 'chrome' } })
  await expectConsistent('https://accounts.google.com/')
})
