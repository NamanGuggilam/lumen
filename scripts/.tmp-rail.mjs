import { _electron as electron } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const out = process.argv[2]
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'rail-')), LUMEN_START_URL: 'data:text/html,<title>Start</title><body style="font:16px system-ui;padding:40px">A page</body>' } })
const ev = (src) => app.evaluate((_e, s) => new Function('w', 'core', `return (${s})(w, core)`)(globalThis.__lumen.focused(), globalThis.__lumen.core), src)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await sleep(2500)
await ev(`(w) => { w.panels.add('data:text/html,x', 'x'); w.panels.add('https://example.com/', 'Example'); w.panels.add('https://example.org/', 'Docs'); w.panels.close(); w.testFocused = true }`)
const W = await ev('w => w.win.getContentBounds().width')
await ev(`w => { w.testCursor = { x: ${W - 2}, y: 300 }; w.edges.tick() }`)
await sleep(1200)
await ev(`w => w.panels.setNowPlaying({ source: { kind: 'panel', id: w.panels.list()[0].id }, title: 'Clair de Lune', artist: 'Debussy', playbackState: 'playing' })`)
await sleep(400)
const shot = async (name) => writeFileSync(`${out}-${name}.png`, Buffer.from(await ev(`async (w) => (await w.panels.frame.view.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))
await shot('rail')
await ev(`w => w.panels.handleInvoke('panel:select', { id: w.panels.list().find((d) => d.title === 'Example').id })`)
await sleep(2500)
await shot('open')
console.log(JSON.stringify(await ev('w => ({ frame: w.panels.frame.view.getBounds(), open: w.panels.isOpen, content: w.contentRect })')))
await app.close()
