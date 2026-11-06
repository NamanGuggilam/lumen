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
    m.lockTab(ids[0]); m.lockTab(ids[1]); m.lockTab(ids[2])
    m.renameTab(ids[5], 'Black holes')
    m.createTab({ url: 'https://en.wikipedia.org/wiki/Penrose_process', parentId: ids[5], activate: false })
    m.createTab({ url: 'https://en.wikipedia.org/wiki/Ergosphere', parentId: ids[5], activate: false })
    core.pushToast({ id: 'demo', kind: 'archived', text: '3 tabs archived', archivedIds: [] })
  }`, theme)
  await sleep(5000)
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await ev('w => w.win.focus()')
  await ev('w => { w.testCursor = { x: 700, y: 400 } }') // keep the real cursor out of the edges
  await sleep(800)
  capture(`${theme}-1-default-autohide`)
  const refocus = async () => { await app.evaluate(({ app }) => app.focus({ steal: true })); await ev('w => w.win.focus()') }
  await refocus(); await ev('w => w.edges.toggle(w.tabsSide)'); await sleep(900)
  capture(`${theme}-2-left-peek`)
  await refocus(); await ev('w => w.edges.setMode(w.tabsSide, "pinned")'); await sleep(700)
  await ev('w => w.edges.setMode(w.panelSide, "pinned")'); await sleep(4000)
  capture(`${theme}-3-both-pinned-music`)
  await ev('w => w.edges.setMode(w.panelSide, "auto")')
  await ev(`(w, core) => { const t = core.model.tabs.find(x => x.url.includes('desmos')); w.openInSplit(t.id) }`); await sleep(3500)
  capture(`${theme}-4-split`)
  await ev('w => w.closeSplit()')
  await ev('w => w.toggleFocusMode()'); await sleep(800)
  capture(`${theme}-5-focus`)
  await ev('w => w.toggleFocusMode()')
  await ev('w => w.run("urlBar.open")'); await sleep(900)
  capture(`${theme}-6-urlbar`)
  await ev('w => w.closeOverlay()'); await sleep(400)
  await refocus(); await ev('w => w.openPeek("https://en.wikipedia.org/wiki/Event_horizon")'); await sleep(3500)
  capture(`${theme}-8-peek`)
  await ev('w => w.closePeek()'); await sleep(600)
  await ev('w => w.run("space.3")'); await sleep(900)
  capture(`${theme}-7-empty`)
  await app.close()
}
console.log('saved to', outDir)
