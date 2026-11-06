// Dev tool: what does Google's sign-in page see? Loads the identifier page ONLY (never types or submits anything).
// Usage: node scripts/google-diagnostics.mjs <outDir> [label] [chrome|firefox|off]   (after `npm run build`; macOS only)
//   mode omitted = whatever the app defaults to. Logs request headers (session.webRequest.onSendHeaders, an
//   observer; no wc.debugger) and page-side identity values, then screenshots the window (winid.swift + screencapture).
import { _electron as electron } from '@playwright/test'
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [outDir, label = 'diag', mode] = process.argv.slice(2)
if (!outDir) throw new Error('usage: google-diagnostics.mjs <outDir> [label] [chrome|firefox|off]')
mkdirSync(outDir, { recursive: true })
const winid = join(outDir, 'winid')
if (!existsSync(winid)) execSync(`swiftc -O scripts/winid.swift -o ${winid}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-gdiag-')), LUMEN_START_URL: 'https://accounts.google.com/signin' },
})
const main = (fn, arg) => app.evaluate(fn, arg)
while (!(await main(() => !!globalThis.__lumen?.focused()?.activeLive()).catch(() => false))) await sleep(100)

// Mode / compat, then record headers and (re)load so the first request is captured too.
if (mode) {
  await main((_e, m) => {
    globalThis.__lumen.core.setSettings({ advanced: m === 'off' ? { googleSignInCompat: false } : { googleSignInCompat: true, googleSignInMode: m } })
  }, mode)
}
await main(() => {
  const wc = globalThis.__lumen.focused().activeLive().wc
  globalThis.__sent = []
  globalThis.__console = []
  wc.on('console-message', (e) => { if (String(e.message ?? '').includes('[lumen-identity]')) globalThis.__console.push(e.message) })
  wc.session.webRequest.onSendHeaders({ urls: ['*://accounts.google.com/*'] }, (d) => {
    if (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame') globalThis.__sent.push({ url: d.url, type: d.resourceType, h: d.requestHeaders })
  })
})
await main(async () => {
  const wc = globalThis.__lumen.focused().activeLive().wc
  await wc.loadURL('https://accounts.google.com/signin').catch(() => {})
})
await sleep(5000)

const pageProbe = `(async () => {
  const d = navigator.userAgentData
  const he = d ? await d.getHighEntropyValues(['fullVersionList','platformVersion','architecture','model','uaFullVersion','bitness']).catch((e) => String(e)) : null
  return {
    href: location.href,
    userAgent: navigator.userAgent, appVersion: navigator.appVersion, platform: navigator.platform, vendor: navigator.vendor,
    webdriver: navigator.webdriver,
    userAgentData: d ? { brands: d.brands, mobile: d.mobile, platform: d.platform, highEntropy: he } : null,
    chrome: typeof window.chrome, chromeKeys: typeof window.chrome === 'object' && window.chrome ? Object.keys(window.chrome) : null,
  }
})()`
const page = await main((_e, src) => globalThis.__lumen.focused().activeLive().wc.executeJavaScript(src), pageProbe)
const sent = await main(() => globalThis.__sent)
const consoleMsgs = await main(() => globalThis.__console)
const last = sent[sent.length - 1]
const pick = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => /^(user-agent|sec-ch-ua)/i.test(k)))
const report = { label, identityConsole: consoleMsgs, mode: mode ?? '(default)', page, requests: sent.map((r) => ({ url: r.url, type: r.type, headers: pick(r.h) })) }
console.log(JSON.stringify(report, null, 2))
writeFileSync(join(outDir, `${label}.json`), JSON.stringify(report, null, 2))

await main(({ app }) => app.focus({ steal: true }))
await main(() => globalThis.__lumen.focused().win.focus())
await sleep(800)
execSync(`screencapture -x -o -l$(${winid}) ${join(outDir, `${label}.png`)}`)
console.log('saved', join(outDir, `${label}.png`))
await app.close()
