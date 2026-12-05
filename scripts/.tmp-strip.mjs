import { _electron as electron } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
const out = process.argv[2]
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>${decodeURIComponent(q.url.slice(1)) || 'Home'}</title><body style="font:16px system-ui;padding:40px">${q.url}</body>`) })
await new Promise((res) => srv.listen(0, '127.0.0.1', res))
const base = `http://127.0.0.1:${srv.address().port}`
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'strip-')), LUMEN_START_URL: `${base}/Home` } })
const ev = (src, arg) => app.evaluate((_e, a) => new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(globalThis.__lumen.focused(), globalThis.__lumen.core, a.arg), { src, arg })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await sleep(2500)
await ev(`(w, core, base) => {
  const m = core.model
  const mk = (t, o = {}) => m.createTab({ url: base + '/' + encodeURIComponent(t), activate: false, intoFolder: false, ...o }).id
  const a = mk('Kerr orbits'), b = mk('ISCO notes'), c = mk('arXiv 2401.1234')
  const g = m.createFolder({ tabIds: [a, b], group: true, name: 'Research' })
  const d = mk('Calculus final'), e = mk('Practice problems')
  const f = m.createFolder({ tabIds: [d, e], name: 'Math 25804' })
  const h = mk('Docs'); const i = mk('Mail (2)')
  m.createFolder({ tabIds: [h], name: 'Reading list' }); m.setFolderCollapsed(m.folders.find((x) => x.name === 'Reading list').id, true)
  const l = mk('Calendar'); m.lockTab ? m.lockTab(l) : m.moveTab(l, { pinned: true, index: 0 })
  core.setSettings({ tabs: { layout: 'horizontal' }, sidebar: { mode: 'pinned' } })
}`, base)
await sleep(1500)
const shot = async (name) => writeFileSync(`${out}-${name}.png`, Buffer.from(await ev(`async (w) => (await w.chrome.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))
await shot('horizontal')
console.log(JSON.stringify(await ev('w => ({ content: w.contentRect, bar: w.tabBarHeight })')))
await ev(`(w, core) => core.setSettings({ tabs: { layout: 'vertical' } })`)
await sleep(800)
await shot('vertical')
await app.close(); srv.close()
