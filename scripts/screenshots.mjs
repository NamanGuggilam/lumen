// Dev tool: launch the built app with a demo profile and capture window screenshots.
// Usage: node scripts/screenshots.mjs <outDir> <prefix>   (needs `npm run build` first; macOS only)
import { _electron as electron } from '@playwright/test'
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [outDir, prefix = 'shot'] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const winid = join(outDir, 'winid')
if (!existsSync(winid)) execSync(`swiftc -O scripts/winid.swift -o ${winid}`)
const capture = (name) => execSync(`screencapture -x -o -l$(${winid}) ${join(outDir, `${prefix}-${name}.png`)}`)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
for (const theme of ['light', 'dark']) {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'shots-')), LUMEN_START_URL: 'https://en.wikipedia.org/wiki/Innermost_stable_circular_orbit' },
  })
  const ev = (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L?.focused(), L?.core, a) }, [src, a])
  while (!(await ev('w => !!w').catch(() => false))) await sleep(100)
  await ev(`(w, core, theme) => {
    core.setSettings({ appearance: { theme } })
    const m = core.model
    const urls = ['https://arxiv.org', 'https://github.com', 'https://scholar.google.com', 'https://news.ycombinator.com', 'https://www.desmos.com/calculator', 'https://en.wikipedia.org/wiki/Kerr_metric', 'https://en.wikipedia.org/wiki/ER%3DEPR']
    const ids = urls.map((url) => m.createTab({ url, activate: false }).id)
    m.pinTab(ids[0]); m.pinTab(ids[1]); m.pinTab(ids[2])
    m.createFolder({ spaceId: m.activeSpaceId, name: 'Black holes', tabIds: [ids[5], ids[6]] })
    core.pushToast({ id: 'demo', kind: 'archived', text: '3 tabs archived', archivedIds: [] })
  }`, theme)
  await sleep(5000)
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  await sleep(800)
  capture(`${theme}-main`)
  await ev('w => w.run("urlBar.open")'); await sleep(900)
  capture(`${theme}-urlbar`)
  await ev('w => w.closeOverlay()'); await ev('w => w.run("space.3")'); await sleep(900)
  capture(`${theme}-empty`)
  await app.close()
}
console.log('saved to', outDir)
