// Dev tool: edge → sidebar latency. Usage: node scripts/measure-edge.mjs [trials=12]   (after `npm run build`)
// Left (tab sidebar, overlay): cursor reaches the edge → first frame where the floating sidebar has moved,
//   and cursor leaves → first frame of the close. Right (panel, native views): cursor at the edge → the
//   animated setBounds call (the compositor starts the slide on its next frame).
// All timestamps are on one clock (performance.timeOrigin + performance.now() in both processes).
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const trials = Number(process.argv[2] ?? 12)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const page = `data:text/html,${encodeURIComponent('<title>Page</title><body style="height:3000px">page</body>')}`
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'edge-')), LUMEN_START_URL: page },
})
const ev = (src, a) =>
  app.evaluate((_e, [s, a]) => {
    const L = globalThis.__lumen
    if (!L?.focused()) return undefined
    return new Function('w', 'core', 'arg', `return (${s})(w, core, arg)`)(L.focused(), L.core, a)
  }, [src, a])
while (!(await ev('w => w?.activeTab()?.title === "Page"').catch(() => false))) await sleep(100)
await sleep(1500)
await app.evaluate(({ app }) => app.focus({ steal: true }))
await ev('w => w.win.focus()')
await ev('w => { w.testCursor = { x: 600, y: 400 } }')
await sleep(500)

const overlayJs = (js) => ev(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
// Frame recorder in the overlay: when .sidebar-float first exists, and the first frame its pose differs.
const arm = () =>
  overlayJs(`(() => {
    window.__edge = { appear: 0, move: 0, frames: [] }
    let first = null
    cancelAnimationFrame(window.__edgeRaf)
    const f = () => {
      const now = performance.timeOrigin + performance.now()
      const el = document.querySelector('.sidebar-float')
      if (el) {
        const pose = Math.round(el.getBoundingClientRect().x) + ':' + getComputedStyle(el).opacity
        if (!window.__edge.appear) { window.__edge.appear = now; first = pose }
        else if (!window.__edge.move && pose !== first) window.__edge.move = now
        if (window.__edge.appear) window.__edge.frames.push(now)
      } else if (window.__edge.appear && !window.__edge.move) window.__edge.move = now // vanished = moved
      window.__edgeRaf = requestAnimationFrame(f)
    }
    window.__edgeRaf = requestAnimationFrame(f)
    return true
  })()`)
const now = () => ev('() => performance.timeOrigin + performance.now()')
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return `median ${s[Math.floor(s.length / 2)].toFixed(1)}ms  p90 ${s[Math.floor(s.length * 0.9)].toFixed(1)}ms  max ${s[s.length - 1].toFixed(1)}ms`
}
const maxGap = (fr) => fr.slice(1).reduce((m, t, i) => Math.max(m, t - fr[i]), 0)

const mode = process.argv[3] ?? 'events' // 'events' = real input events (current); 'poll' = cursor seam (old path)
if (mode === 'events') {
  // Chromium synthesizes mouse events at the PHYSICAL cursor when views change under it; park the
  // window beside the physical cursor so only the script's events reach it.
  await ev(`w => {
    const { screen } = process.mainModule ? process.mainModule.require('electron') : require('electron')
    const c = screen.getCursorScreenPoint()
    const b = w.win.getBounds()
    w.win.setBounds({ ...b, x: c.x + 40, y: Math.max(0, c.y - 200) })
  }`).catch(async () => {
    await app.evaluate(({ screen, BaseWindow }) => {
      const c = screen.getCursorScreenPoint()
      for (const win of BaseWindow.getAllWindows()) { const b = win.getBounds(); win.setBounds({ ...b, x: c.x + 40, y: Math.max(0, c.y - 200) }) }
    })
  })
  await sleep(500)
  await ev('w => { w.testCursor = undefined }')
}
const H = (await ev('w => w.win.getContentBounds()')).height
const W = (await ev('w => w.win.getContentBounds()')).width
const y = Math.round(H / 2)
// Input events land on whichever view is under the point; at the very edges that's the chrome view (page gutter).
const moveChrome = (x) => ev(`w => w.chrome.webContents.sendInputEvent({ type: 'mouseMove', x: ${x}, y: ${y} })`)
const movePage = (x) => ev(`w => { const b = w.activeLive().view.getBounds(); w.activeLive().wc.sendInputEvent({ type: 'mouseMove', x: ${x} - b.x, y: ${y} - b.y }) }`)
const toEdge = async (x) => (mode === 'events' ? moveChrome(x) : ev(`w => { w.testCursor = { x: ${x}, y: ${y} } }`))
const toMiddle = async () => (mode === 'events' ? movePage(600) : ev('w => { w.testCursor = { x: 600, y: 400 } }'))
// Keep the pointer "over the sidebar" while it is open (events must stay fresh or the OS cursor takes over).
const holdOver = (on) =>
  ev(on ? `w => { clearInterval(w.__hold); w.__hold = setInterval(() => w.overlay.webContents.sendInputEvent({ type: 'mouseMove', x: 60, y: 200 }), 60) }` : `w => { clearInterval(w.__hold); w.overlay.webContents.sendInputEvent({ type: 'mouseLeave', x: 400, y: 200 }) }`)

async function waitMove(limit = 120) {
  let m
  for (let k = 0; k < limit; k++) {
    await sleep(5)
    m = await overlayJs('window.__edge')
    if (m.move) break
  }
  return m
}

const open = [], flick = [], close = [], gaps = [], right = []
for (const kind of ['dwell', 'flick']) {
  for (let i = 0; i < trials; i++) {
    await toMiddle()
    await sleep(250)
    await arm()
    if (kind === 'flick' && mode === 'events') {
      for (const x of [200, 120, 40]) {
        await movePage(x)
        await sleep(8)
      }
    }
    const t0 = await now()
    await toEdge(1)
    const m = await waitMove()
    ;(kind === 'dwell' ? open : flick).push(m.move - t0)
    if (mode === 'events') await holdOver(true)
    await sleep(400)
    gaps.push(maxGap((await overlayJs('window.__edge')).frames.slice(0, 20)))
    // leave
    await overlayJs(`(() => { const el = document.querySelector('.sidebar-float'); window.__edge.move = 0; window.__edgeOpenPose = Math.round(el.getBoundingClientRect().x) + ':' + getComputedStyle(el).opacity; cancelAnimationFrame(window.__edgeRaf); const f = () => { const el = document.querySelector('.sidebar-float'); const pose = el ? Math.round(el.getBoundingClientRect().x) + ':' + getComputedStyle(el).opacity : 'gone'; if (!window.__edge.move && pose !== window.__edgeOpenPose) window.__edge.move = performance.timeOrigin + performance.now(); window.__edgeRaf = requestAnimationFrame(f) }; window.__edgeRaf = requestAnimationFrame(f); return true })()`)
    if (mode === 'events') await holdOver(false)
    const t1 = await now()
    await toMiddle()
    const c = await waitMove(150)
    if (kind === 'dwell') close.push(c.move - t1)
    await sleep(500)
    if (mode !== 'events') break // the old path has no flick
  }
  if (mode !== 'events') { flick.length = 0; break }
}

// Right edge: time to the animated native slide.
await ev(`w => { w.__rightLog = []; const orig = w.panels.layout.bind(w.panels); w.panels.layout = (o) => { if (o.visible && o.animate) w.__rightLog.push(performance.timeOrigin + performance.now()); return orig(o) } }`)
for (let i = 0; i < trials; i++) {
  await toMiddle()
  await sleep(300)
  await ev('w => { w.__rightLog.length = 0 }')
  const t0 = await now()
  await toEdge(W - 1)
  let log = []
  for (let k = 0; k < 100 && !log.length; k++) {
    await sleep(5)
    log = await ev('w => w.__rightLog')
  }
  right.push(log[0] - t0)
  await toMiddle()
  await sleep(600)
}

console.log(`mode: ${mode}`)
console.log(`left  edge → first moving frame: ${stats(open)}`)
if (flick.length) console.log(`left  flick → first moving frame: ${stats(flick)}`)
console.log(`left  leave → close starts:      ${stats(close)}`)
console.log(`left  worst frame gap (open):    ${stats(gaps)}`)
console.log(`right edge → slide starts:       ${stats(right)}`)
await app.close()
