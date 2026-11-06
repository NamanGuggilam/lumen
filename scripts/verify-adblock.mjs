// Network check: real prebuilt lists load, ads are blocked, an exception turns blocking off for that site.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'adblock-')), LUMEN_START_URL: 'about:blank' } })
const ev = (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'b', 'arg', `return (${s})(w, core, b, arg)`)(L?.focused(), L?.core, L?.blocker, a) }, [src, a])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
while (!(await ev('w => !!w?.activeLive()').catch(() => false))) await sleep(100)
const t0 = Date.now()
await ev('async (w, c, b) => { await b.load() }')
let st = await ev('(w, c, b) => b.status()')
console.log('prebuilt lists:', Date.now() - t0, 'ms →', JSON.stringify(st))
if (!st.ready) {
  // Lists unreachable (e.g. GitHub blocked on this network): verify the wiring with real ad/tracker rules inline.
  await ev(`(w, c, b) => b.loadFilters(['||doubleclick.net^', '||googlesyndication.com^', '||amazon-adsystem.com^', '||scorecardresearch.com^', '||chartbeat.com^', '||googletagservices.com^', '||adnxs.com^', '||outbrain.com^', '||taboola.com^'].join('\\n'))`)
  console.log('using inline filters →', JSON.stringify(await ev('(w, c, b) => b.status()')))
}
const visit = async (url) => { await ev(`async (w) => { await w.activeLive().wc.loadURL(${JSON.stringify(url)}).catch(() => {}) }`); await sleep(5000) }
const before = (await ev('(w, c, b) => b.status()')).blockedTotal
await visit('https://www.cnn.com/')
const afterCnn = (await ev('(w, c, b) => b.status()')).blockedTotal
console.log('blocked on cnn.com:', afterCnn - before)
await ev(`(w, c) => c.setSettings({ privacy: { adblockExceptions: ['cnn.com'] } })`)
await visit('https://www.cnn.com/')
const afterException = (await ev('(w, c, b) => b.status()')).blockedTotal
console.log('blocked on cnn.com with exception:', afterException - afterCnn)
await ev(`(w, c) => c.setSettings({ privacy: { adblockExceptions: [], adblock: false } })`)
await visit('https://www.cnn.com/')
console.log('blocked with blocker off:', (await ev('(w, c, b) => b.status()')).blockedTotal - afterException)
await app.close()
