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
    // Signed out, each of these redirects through accounts.google.com before landing.
    for (const url of ['https://mail.google.com/', 'https://classroom.google.com/', 'https://docs.google.com/']) {
      aborted.length = 0
      await clickLinkTo(url)
      await arrives(/^https:\/\/[a-z.]*google\.com\//)
      expect(aborted, url).not.toContain('net::ERR_ABORTED')
    }
  })
}

test('a search runs, and clicking a result navigates away (normal, ⌘ and middle click)', async () => {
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

test('accounts.google.com loads the sign-in page with the Chrome identity (mode A)', async () => {
  await setSettings({ advanced: { googleSignInCompat: true, googleSignInMode: 'chrome' } })
  await goto('https://accounts.google.com/')
  await sleep(1000)
  expect(await href()).toMatch(/^https:\/\/accounts\.google\.com\//)
  expect(await tab.ev<string>('document.title')).toMatch(/Sign in/i)
  expect(await tab.ev<string>('navigator.userAgentData.brands.map((b) => b.brand).join("|")')).toContain('Google Chrome')
})

test('the identity script stays on accounts.google.com (google.com keeps the plain identity)', async () => {
  await goto('https://www.google.com/')
  expect(await tab.ev<string>('(navigator.userAgentData?.brands ?? []).map((b) => b.brand).join("|")')).not.toContain('Google Chrome')
  expect(await tab.ev<string>('navigator.userAgent')).not.toMatch(/Firefox|Chrome\/156\.0\.0\.0/)
})
