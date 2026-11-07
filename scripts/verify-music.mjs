// Verification (network): music in the right panel survives hiding, Space switches and tab churn,
// and the Now Playing pill appears. Uses YouTube Music (plays logged out). Usage: node scripts/verify-music.mjs
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'verify-music-')), LUMEN_START_URL: 'https://example.com/' },
})
const ev = (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L?.focused(), L?.core, a) }, [src, a])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
while (!(await ev('w => !!w?.panels').catch(() => false))) await sleep(100)
await app.evaluate(({ app }) => app.focus({ steal: true }))

// Music panel → YouTube Music, a specific track; show the right panel (pinned) so the view exists.
await ev(`(w, core) => core.setSettings({ panels: { musicServices: ['youtube-music'] } })`)
await ev(`w => w.edges.setMode(w.panelSide, 'pinned')`)
await sleep(1500)
const music = await ev(`w => w.panels.list().find(p => p.kind === 'music')`)
log('music panel', music?.url)
await app.evaluate(async ({ webContents }) => {
  const wc = webContents.getAllWebContents().find((c) => c.getURL().startsWith('https://music.youtube.com'))
  await wc?.loadURL('https://music.youtube.com/watch?v=fJ9rUzIMcZQ').catch(() => {})
})
await sleep(6000)
await app.evaluate(async ({ webContents }) => {
  const wc = webContents.getAllWebContents().find((c) => c.getURL().startsWith('https://music.youtube.com'))
  await wc?.executeJavaScript(`document.querySelector('#play-pause-button')?.click()`, true)
})
await sleep(5000)
const audible = () => app.evaluate(({ webContents }) => !!webContents.getAllWebContents().find((c) => c.getURL().startsWith('https://music.youtube.com'))?.isCurrentlyAudible())
const np = () => ev('w => w.media.current()')
const pillVisible = () => ev('w => w.panels.uiState().mode')
log('playing?', await audible(), 'now playing:', JSON.stringify(await np()))

const checks = []
const check = async (label) => { const a = await audible(); checks.push([label, a]); log(a ? 'OK ' : 'FAIL', label) }
await check('after start')
await ev(`w => w.edges.setMode(w.panelSide, 'auto')`); await sleep(1500)
await check('right panel hidden')
log('pill:', await pillVisible(), JSON.stringify((await np())?.title))
await ev('w => w.run("space.2")'); await sleep(1500); await check('switched to Space 2')
await ev('w => w.run("space.3")'); await sleep(1500); await check('switched to Space 3')
for (let i = 0; i < 3; i++) await ev(`(w, core) => core.model.createTab({ url: 'https://example.org/?' + Math.random() })`)
await sleep(2500); await check('opened 3 tabs')
await ev(`w => { w.run('tab.close'); w.run('tab.close') }`); await sleep(1500); await check('closed 2 tabs (Done)')
await ev('w => w.run("space.1")'); await sleep(1500); await check('back to Space 1')
// Pill controls: pause → silent, play → audible again.
await ev(`w => w.panels.handleInvoke('panel:pill', { action: 'toggle' })`); await sleep(2500)
const paused = !(await audible()); log(paused ? 'OK ' : 'FAIL', 'pill pause'); checks.push(['pill pause', paused])
await ev(`w => w.panels.handleInvoke('panel:pill', { action: 'toggle' })`); await sleep(3000); await check('pill play')
console.log('\nRESULT', checks.every(([, ok]) => ok) ? 'PASS' : 'FAIL', JSON.stringify(checks))
await app.close()
