// Frame timings during sidebar/panel open+close on a heavy page (YouTube).
// Usage: node scripts/measure-motion.mjs   (after `npm run build`; needs network)
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const URL = process.argv[2] ?? 'https://www.youtube.com/'
const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'motion-')), LUMEN_START_URL: URL } })
const ev = (src, a) => app.evaluate((_e, [s, a]) => { const L = globalThis.__lumen; return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L?.focused(), L?.core, a) }, [src, a])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
while (!(await ev('w => !!w?.activeLive()').catch(() => false))) await sleep(100)
await sleep(9000) // let YouTube settle
await app.evaluate(({ app }) => app.focus({ steal: true }))
await ev('w => { w.win.focus(); w.testCursor = { x: 800, y: 500 } }')

const REC = `(() => { window.__f = []; window.__on = true; let last = 0; const tick = (t) => { if (last) window.__f.push(t - last); last = t; if (window.__on) requestAnimationFrame(tick) }; requestAnimationFrame(tick); return true })()`
const STOP = `(() => { window.__on = false; return window.__f })()`
const targets = { page: 'w.activeLive().wc', overlay: 'w.overlay.webContents', chrome: 'w.chrome.webContents' }
const record = async () => { for (const t of Object.values(targets)) await ev(`w => ${t}.executeJavaScript(${JSON.stringify(REC)})`) }
const collect = async () => { const out = {}; for (const [k, t] of Object.entries(targets)) out[k] = await ev(`w => ${t}.executeJavaScript(${JSON.stringify(STOP)})`); return out }

const results = {}
const add = (name, frames) => { for (const [k, v] of Object.entries(frames)) (results[`${name} · ${k}`] ??= []).push(...v) }

async function scenario(name, run) {
  for (let i = 0; i < 5; i++) {
    await record(); await sleep(60)
    await run(i)
    await sleep(450)
    add(name, await collect())
    await sleep(300)
  }
}

// 1) Floating peek: open (glide in) + close (slide out) — overlay CSS transform/opacity.
await scenario('left peek open+close', async () => {
  await ev('w => { w.edges.setMode(w.tabsSide, "auto"); w.edges.toggle(w.tabsSide) }'); await sleep(330)
  await ev('w => { w.testCursor = { x: 120, y: 500 } }'); await sleep(60)
  await ev('w => { w.testCursor = { x: 800, y: 500 } }') // leave → hide after 300ms + 200ms slide
  await sleep(700)
})
// 2) Pin / unpin: native page-card glide (View.setBounds animate) + docked sidebar CSS slide.
await scenario('left pin/unpin (native page glide)', async (i) => {
  await ev(`w => w.edges.setMode(w.tabsSide, ${i % 2 === 0 ? '"pinned"' : '"auto"'})`)
})
// 3) Right panel slide in/out (native frame + web view).
await scenario('right panel slide in/out', async (i) => {
  await ev(`w => w.edges.setMode(w.panelSide, ${i % 2 === 0 ? '"pinned"' : '"auto"'})`)
})
// 4) Alternative for comparison: per-frame setBounds from main (manual 60 Hz stepping).
await ev('w => w.edges.setMode(w.tabsSide, "auto")'); await sleep(600)
await scenario('page glide via per-frame setBounds (comparison)', async (i) => {
  await ev(`async (w) => {
    const lt = w.activeLive(); const from = lt.view.getBounds()
    const to = { ...from, x: ${i % 2 === 0} ? from.x + 240 : from.x - 240, width: ${i % 2 === 0} ? from.width - 240 : from.width + 240 }
    const t0 = Date.now(), dur = 240
    await new Promise((res) => { const step = () => { const p = Math.min(1, (Date.now() - t0) / dur); const e = 1 - Math.pow(1 - p, 3)
      lt.view.setBounds({ x: Math.round(from.x + (to.x - from.x) * e), y: from.y, width: Math.round(from.width + (to.width - from.width) * e), height: from.height })
      if (p < 1) setTimeout(step, 16); else res() }; step() })
  }`)
})

const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]
console.log('\nscenario · renderer                          frames   median   p95    max   >20ms')
for (const [k, v] of Object.entries(results)) {
  if (!v.length) continue
  const over = v.filter((d) => d > 20).length
  console.log(`${k.padEnd(52)} ${String(v.length).padStart(5)} ${pct(v, 0.5).toFixed(1).padStart(8)} ${pct(v, 0.95).toFixed(1).padStart(6)} ${Math.max(...v).toFixed(1).padStart(6)} ${String(over).padStart(6)}`)
}
await app.close()
