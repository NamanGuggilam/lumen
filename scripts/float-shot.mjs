// Dev tool: a picture of the real window in the floating Liquid Glass look (appearance.glass.frame = 'none').
// Usage: node scripts/float-shot.mjs <out.png> [light|dark]   (needs `npm run build` first; macOS only)
// The look is read when a window is created, so the profile is set up in one launch and photographed in a second.
import { _electron as electron } from '@playwright/test'
import { execSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [out = 'float.png', theme = 'dark'] = process.argv.slice(2)
const dir = mkdtempSync(join(tmpdir(), 'float-'))
const winid = join(dir, 'winid')
if (!existsSync(winid)) execSync(`swiftc -O scripts/winid.swift -o ${winid}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const launch = () => electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: join(dir, 'profile'), LUMEN_START_URL: 'https://example.com' } })
const evaluator = (app) => (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L?.focused(), L?.core, a) }, [src, a])

let app = await launch()
let ev = evaluator(app)
while (!(await ev('w => !!w').catch(() => false))) await sleep(100)
await ev(`(w, core, theme) => { core.setSettings({ appearance: { theme, style: 'glass', glass: { frame: 'none' } } }) }`, theme)
await sleep(600)
await app.close()

app = await launch()
ev = evaluator(app)
while (!(await ev('w => !!w').catch(() => false))) await sleep(100)
await ev(`(w, core) => {
  const m = core.model
  for (const url of ['https://arxiv.org', 'https://github.com', 'https://en.wikipedia.org/wiki/Kerr%E2%80%93Newman_metric']) m.createTab({ url, activate: false })
}`)
await sleep(3500)
execSync(`screencapture -x -o -l$(${winid}) ${out}`)
await app.close()
console.log('saved', out)
