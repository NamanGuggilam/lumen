/**
 * Two-finger swipe between Spaces on the docked sidebar. Wheel sequences are synthesized with
 * `webContents.sendInputEvent({ type: 'mouseWheel' })` (Electron has no phase / momentumPhase fields, so momentum is
 * a decaying tail of ordinary events, exactly what the gesture model sees from macOS).
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'
import { SPACE_SWIPE } from '../../src/shared/spaceSwipe'

const GAIN = SPACE_SWIPE.gain

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication

test.beforeAll(async () => {
  app = await launchLumen({ userData: freshUserData('lumen-swipe-'), startUrl: 'data:text/html,<title>Home</title>home' })
  await app.evaluate(({ app }) => app.focus({ steal: true }))
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('sidebar.toggle'))
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen.focused().edgeView('left').mode)).toBe('pinned')
  await expect.poll(() => chrome<number>(`document.querySelectorAll('[data-testid="rail-space"]').length`)).toBeGreaterThan(0)
  while ((await normal()).length < 3) await invoke('space:create', { name: 'Space ' + Math.random().toString(36).slice(2, 5), color: '#8a9a7b' })
  await app.evaluate((_e) => {
    const core = (globalThis as any).__lumen.core
    const orig = core.model.activateSpace.bind(core.model)
    ;(globalThis as any).__acts = []
    core.model.activateSpace = (...a: unknown[]) => {
      ;(globalThis as any).__acts.push(a[0])
      return orig(...a)
    }
  })
  await chrome(`(() => { window.__wp = []; window.__wn = 0; window.addEventListener('wheel', (e) => { window.__wn++; window.__wp.push(e.defaultPrevented); if (window.__want && window.__wn >= window.__want) { window.__snap = window.__read(); window.__want = 0 } }, { passive: true }); return 1 })()`)
})
test.afterAll(async () => {
  await app?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
  }, src) as Promise<T>
const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
const invoke = (channel: string, payload?: unknown) =>
  chrome(`window.browserAPI.invoke(${JSON.stringify(channel)}${payload === undefined ? '' : ', ' + JSON.stringify(payload)}).then(() => 1)`)
const spaces = () => ev<{ id: string; kind?: string }[]>('w => w.snapshot().spaces')
const normal = async () => (await spaces()).filter((s) => s.kind !== 'inbox' && s.kind !== 'quick')
const activeId = () => ev<string>('w => w.snapshot().activeSpaceId')
const acts = () => app.evaluate(() => (globalThis as any).__acts as string[])
const clearActs = () => app.evaluate(() => ((globalThis as any).__acts.length = 0))
const goto = async (i: number) => {
  const id = (await normal())[i]!.id
  await invoke('space:activate', { spaceId: id })
  await expect.poll(activeId).toBe(id)
  await expect.poll(() => chrome<string>(`getComputedStyle(document.querySelector('.sb-track')).transform`)).toBe('none')
  await clearActs()
}

const trackPoint = () =>
  chrome<{ x: number; y: number; w: number }>(`(() => { const r = document.querySelector('.sb-track').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width } })()`)

interface Reading {
  tx: number
  swiping: boolean
  neighbors: number
  ind: { ty: number; opacity: number } | null
  tops: number[]
  prevented: boolean[]
}
const READ = `(() => {
  const m = new DOMMatrix(getComputedStyle(document.querySelector('.sb-track')).transform)
  const i = document.querySelector('.sb-rail-ind')
  const im = i ? new DOMMatrix(getComputedStyle(i).transform) : null
  return {
    tx: m.m41, swiping: document.querySelector('.sb-root').hasAttribute('data-swiping'),
    neighbors: [...document.querySelectorAll('[data-testid="swipe-neighbor"]')].filter((n) => getComputedStyle(n).visibility !== 'hidden').length, // shown neighbours (they stay mounted, hidden, between swipes)
    ind: i ? { ty: im.m42, opacity: parseFloat(getComputedStyle(i).opacity) } : null,
    tops: [...document.querySelectorAll('.sb-rail-stack [data-space-id]')].map((b) => b.offsetTop),
    prevented: window.__wp.splice(0),
  }
})()`

/**
 * Send wheel events from main at `interval` ms, optionally read the chrome state `readAfter` ms after the last one
 * (inside the gesture's idle window), and return it.
 */
async function wheelsOnce(seq: [number, number][], opts: { interval?: number; readAfter?: number; target?: 'chrome' | 'page'; at?: { x: number; y: number } } = {}): Promise<Reading | null> {
  const at = opts.at ?? (await trackPoint())
  const before = await chrome<number>('window.__wn')
  if (opts.readAfter !== undefined && (opts.target ?? 'chrome') === 'chrome') await chrome(`window.__read = () => ${READ}; window.__snap = null; window.__want = ${before + seq.length}; 1`)
  return app.evaluate(
    async (_e, a) => {
      const w = (globalThis as any).__lumen.focused()
      const wc = a.target === 'page' ? w.activeLive().wc : w.chrome.webContents
      for (const [dx, dy] of a.seq) {
        wc.sendInputEvent({ type: 'mouseWheel', x: Math.round(a.at.x), y: Math.round(a.at.y), deltaX: -dx, deltaY: -dy, // sendInputEvent deltas have the opposite sign of the DOM wheel's
           hasPreciseScrollingDeltas: true, canScroll: true })
        await new Promise((r) => setTimeout(r, a.interval))
      }
      if (a.readAfter === undefined) return null
      // The renderer snapshots its own state in the task of the last event (see the wheel listener in beforeAll),
      // so a stalled renderer cannot let the gesture's idle timer fire before we read.
      if (a.target === 'chrome') {
        for (let i = 0; i < 150 && !(await w.chrome.webContents.executeJavaScript('window.__snap')); i++) await new Promise((r) => setTimeout(r, 20))
        return (await w.chrome.webContents.executeJavaScript('window.__snap')) ?? w.chrome.webContents.executeJavaScript(a.read) // coalesced events: fall back to a direct read
      }
      await new Promise((r) => setTimeout(r, a.readAfter))
      return w.chrome.webContents.executeJavaScript(a.read)
    },
    { seq, before, interval: opts.interval ?? 16, at, target: opts.target ?? 'chrome', readAfter: opts.readAfter, read: READ },
  ) as Promise<Reading | null>
}
/**
 * A window that another process has just covered or de-focused can drop synthetic input: if the renderer saw none of
 * the events (and we are reading chrome state), wait for the sequence's gesture to end and send it again.
 */
async function wheels(seq: [number, number][], opts: Parameters<typeof wheelsOnce>[1] = {}): Promise<Reading | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = (opts.target ?? 'chrome') === 'chrome' ? await chrome<number>('window.__wn') : 0
    await app.evaluate(({ app }) => app.focus({ steal: true }))
    const r = await wheelsOnce(seq, opts)
    if ((opts.target ?? 'chrome') !== 'chrome' || (await chrome<number>('window.__wn')) > before) return r
    await new Promise((x) => setTimeout(x, 300))
  }
  return wheelsOnce(seq, opts)
}
const repeat = (n: number, dx: number, dy = 0): [number, number][] => Array.from({ length: n }, () => [dx, dy])
/** Momentum tail: geometrically decaying deltas, like the events macOS sends after the fingers lift. */
const tail = (from: number, n = 24, ratio = 0.9): [number, number][] => {
  let d = from
  return Array.from({ length: n }, () => [(d *= ratio), 0] as [number, number])
}
const settled = () => expect.poll(() => chrome<string>(`getComputedStyle(document.querySelector('.sb-track')).transform`), { timeout: 5000 }).toBe('none')

test('mid-gesture the track follows the fingers (× gain), the neighbour is beside it and the rail square moves', async () => {
  await goto(1)
  const { w } = await trackPoint()
  const r = (await wheels(repeat(12, 5), { readAfter: 30 }))!
  expect(r.swiping).toBe(true)
  expect(r.neighbors).toBe(2)
  expect(Math.abs(r.tx + 60 * GAIN)).toBeLessThan(2) // 12 x 5 px of finger travel, content moving left (× gain)
  expect(Math.abs(r.tx)).toBeLessThan(w / 2)
  expect(r.ind!.opacity).toBe(1)
  const step = r.tops[1]! - r.tops[0]!
  // Square: 60 × gain px of the column width, so that fraction of one rail step below Space 2's slot.
  expect(r.ind!.ty).toBeCloseTo(r.tops[1]! + ((60 * GAIN) / w) * step, 0)
  expect(r.prevented.at(-1)).toBe(true)
  await settled()
  expect(await acts()).toEqual([]) // slow, short, released by gap: back to Space 2, no activate
})

test('a drag past half snaps to the next Space with exactly one space:activate', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const n = Math.ceil((w * 0.7) / GAIN / 14)
  await wheels(repeat(n, 14))
  const want = (await normal())[1]!.id
  await expect.poll(activeId).toBe(want)
  await settled()
  expect(await acts()).toEqual([want])
  // the rail's own square took over; the moving one is hidden again
  expect(await chrome<number>(`parseFloat(getComputedStyle(document.querySelector('.sb-rail-ind')).opacity)`)).toBe(0)
  expect(await chrome<boolean>(`document.querySelector('.sb-rail-btn.active').dataset.spaceId === ${JSON.stringify(want)}`)).toBe(true)
  expect(await chrome<number>(`[...document.querySelectorAll('[data-testid="swipe-neighbor"]')].filter((n) => getComputedStyle(n).visibility !== 'hidden').length`)).toBe(0) // neighbours hidden again (they stay mounted, ready)
})

test('swiping back (fingers right) goes to the previous Space', async () => {
  await goto(2)
  const { w } = await trackPoint()
  await wheels(repeat(Math.ceil((w * 0.7) / GAIN / 14), -14))
  const want = (await normal())[1]!.id
  await expect.poll(activeId).toBe(want)
  await settled()
  expect(await acts()).toEqual([want])
})

test('a short fast flick advances (released by momentum, well under half the width)', async () => {
  await goto(0)
  // A deliberate flick: fast and with real travel (the friction tuning ignores tiny or slow ones).
  await wheels([...repeat(4, 18), ...tail(18)])
  const want = (await normal())[1]!.id
  await expect.poll(activeId).toBe(want)
  await settled()
  expect(await acts()).toEqual([want])
})

test('a small slow drag springs back without switching', async () => {
  await goto(1)
  const cur = await activeId()
  await wheels(repeat(10, 4)) // 40 px at 0.25 px/ms
  await settled()
  expect(await activeId()).toBe(cur)
  expect(await acts()).toEqual([])
})

test('past the first Space it rubber-bands (resists) and springs back; past the last too', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const r = (await wheels(repeat(12, -15), { readAfter: 30 }))! // 180 px the wrong way
  expect(r.tx).toBeGreaterThan(0)
  expect(r.tx).toBeLessThan(0.22 * w) // never past the max stretch
  expect(r.tx).toBeLessThan(180 * 0.9) // and clearly less than the fingers
  expect(r.neighbors).toBe(1) // only the existing neighbour is mounted
  await settled()
  expect(await acts()).toEqual([])
  await goto(2)
  const l = (await wheels(repeat(12, 15), { readAfter: 30 }))!
  expect(l.tx).toBeLessThan(0)
  expect(l.tx).toBeGreaterThan(-0.22 * w)
  await settled()
  expect(await acts()).toEqual([])
})

test('vertical scrolling is left alone (not consumed, no track movement); horizontal is consumed', async () => {
  await goto(1)
  const v = (await wheels(repeat(10, 0, 20), { readAfter: 20 }))!
  expect(v.tx).toBe(0)
  expect(v.swiping).toBe(false)
  expect(v.prevented.every((p) => !p)).toBe(true)
  await new Promise((r) => setTimeout(r, 200))
  await chrome(`window.__wp.length = 0`)
  const h = (await wheels(repeat(6, 12), { readAfter: 20 }))!
  expect(h.prevented.slice(2).every(Boolean)).toBe(true)
  await settled()
})

test('horizontal wheel over the web page does not switch Spaces', async () => {
  await goto(1)
  const cur = await activeId()
  await ev(`(w, core) => { core.model.createTab({ url: 'data:text/html,<title>Wide</title><body style="width:4000px;height:4000px">wide</body>', activate: true }); return 1 }`)
  await expect.poll(() => ev<boolean>('w => !!w.activeLive()')).toBe(true)
  await ev(`async (w) => { await w.activeLive().wc.executeJavaScript("window.__wheels = 0; window.addEventListener('wheel', () => window.__wheels++, { passive: true }); 1"); return 1 }`)
  await clearActs()
  await wheels([...repeat(20, 20), ...tail(20)], { target: 'page', at: { x: 300, y: 300 } })
  expect(await ev<number>(`w => w.activeLive().wc.executeJavaScript('window.__wheels')`)).toBeGreaterThan(5) // the page did get them
  await new Promise((r) => setTimeout(r, 400))
  expect(await activeId()).toBe(cur)
  expect(await acts()).toEqual([])
  expect(await chrome<string>(`getComputedStyle(document.querySelector('.sb-track')).transform`)).toBe('none')
})

test('Inbox is outside the swipe sequence; keyboard Space switching still works', async () => {
  await invoke('space:activate', { spaceId: (await spaces()).find((s) => s.kind === 'inbox')!.id })
  await clearActs()
  const inbox = await activeId()
  await wheels(repeat(14, 20))
  await new Promise((r) => setTimeout(r, 300))
  expect(await activeId()).toBe(inbox)
  await goto(0)
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('space.next'))
  await expect.poll(activeId).toBe((await normal())[1]!.id)
})

test('frame timing while swiping (rAF gaps)', async () => {
  await goto(0)
  await chrome(`(() => { window.__gaps = []; let last = performance.now(); const f = (t) => { window.__gaps.push(t - last); last = t; window.__raf = requestAnimationFrame(f) }; window.__raf = requestAnimationFrame(f); return 1 })()`)
  await wheels([...repeat(18, 14), ...tail(14, 10)])
  await expect.poll(activeId).toBe((await normal())[1]!.id)
  await settled()
  await goto(1)
  await wheels(repeat(40, 12), { interval: 16 }) // slow full drag, released by gap
  await settled()
  const g = await chrome<number[]>(`(() => { cancelAnimationFrame(window.__raf); return window.__gaps })()`)
  const sorted = [...g].sort((a, b) => a - b)
  const stat = { frames: g.length, median: sorted[Math.floor(g.length / 2)], p95: sorted[Math.floor(g.length * 0.95)], max: sorted.at(-1), over33: g.filter((x) => x > 33).length }
  console.log('SWIPE_FRAME_GAPS_MS', JSON.stringify(stat))
  expect(stat.p95!).toBeLessThan(50)
})

// Same component and hook as the docked one. Opt-in (LUMEN_E2E_FLOAT=1): the synthetic edge-hover that opens the card is
// racy when other Electron apps compete for focus, which flakes the open, not the swipe.
test('the floating sidebar (overlay view) swipes between Spaces too', async () => {
  test.skip(!process.env.LUMEN_E2E_FLOAT, 'opt-in: set LUMEN_E2E_FLOAT=1')
  const fa = await launchLumen({ userData: freshUserData('lumen-swipe-float-') })
  const fev = <T>(src: string) => fa.evaluate((_e, s) => new Function('w', `return (${s})(w)`)((globalThis as any).__lumen.focused()), src) as Promise<T>
  const ov = <T>(js: string) => fev<T>(`w => w.overlay.webContents.executeJavaScript(${JSON.stringify(js)})`)
  try {
    await fev('w => { w.testFocused = true; w.testCursor = { x: 2, y: 300 }; w.edges.tick() }')
    await expect.poll(() => fev<string | null>('w => w.overlayHost.kind'), { timeout: 2000 }).toBe('sidebar')
    await expect.poll(() => ov<boolean>(`!!document.querySelector('.sidebar-float .sb-track')`), { timeout: 5000 }).toBe(true)
    await new Promise((r) => setTimeout(r, 800)) // let the card settle
    const sp = (await fev<{ id: string; kind?: string }[]>('w => w.snapshot().spaces')).filter((s) => s.kind !== 'inbox' && s.kind !== 'quick')
    const first = await fev<string>('w => w.snapshot().activeSpaceId')
    expect(first).toBe(sp[0]!.id)
    const r = await ov<{ x: number; y: number }>(`(() => { const r = document.querySelector('.sidebar-float .sb-track').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    // Synthetic input to the overlay view can lag right after it opens: retry the gesture (same result each time).
    for (let attempt = 0; attempt < 3; attempt++) {
      await fev(`async (w) => {
        for (let i = 0; i < 14; i++) { w.overlay.webContents.sendInputEvent({ type: 'mouseWheel', x: ${Math.round(r.x)}, y: ${Math.round(r.y)}, deltaX: -14, deltaY: 0, hasPreciseScrollingDeltas: true, canScroll: true }); await new Promise((x) => setTimeout(x, 16)) }
        return 1
      }`)
      const moved = await expect.poll(() => fev<string>('w => w.snapshot().activeSpaceId'), { timeout: 1500 }).toBe(sp[1]!.id).then(() => true, () => false)
      if (moved) break
    }
    expect(await fev<string>('w => w.snapshot().activeSpaceId')).toBe(sp[1]!.id)
  } finally {
    await fa.close()
  }
})

test('swipes chain: a second swipe that starts during the first one\'s momentum tail switches again right away', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const n = Math.ceil((w * 0.7) / GAIN / 14)
  const list = await normal()
  // swipe 1 (drag + the start of a macOS-style integer momentum tail), then the fingers come down again: rising
  // deltas and a second full drag, with no idle gap in between.
  // The second touch comes after the first swipe's momentum has run ~300ms (past the re-engage cooldown).
  const tail1: [number, number][] = [[6, 0], [5, 0], [5, 0], [4, 0], [4, 0], [3, 0], [3, 0], [2, 0], [2, 0], [2, 0], [1, 0], [1, 0], [1, 0], [1, 0], [1, 0], [1, 0], [1, 0], [1, 0]]
  const seq: [number, number][] = [...repeat(n, 14), ...tail1, [3, 0], [5, 0], [8, 0], [12, 0], ...repeat(n, 14), [6, 0], [5, 0], [5, 0], [4, 0], [4, 0]]
  const t0 = Date.now()
  await wheels(seq)
  await expect.poll(activeId, { timeout: 3000 }).toBe(list[2]!.id)
  expect(Date.now() - t0).toBeLessThan(2500)
  await settled()
  expect(await acts()).toEqual([list[1]!.id, list[2]!.id])
})

test('the neighbour preview becomes the current list (same element: nothing is rebuilt or re-fetched after a switch)', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  await chrome(`(() => { const n = document.querySelector('.dock [data-testid="swipe-neighbor"][data-side="next"]'); n.__marker = 'kept'; return n.dataset.spaceId })()`)
  const n = Math.ceil((w * 0.75) / GAIN / 14)
  await wheels(repeat(n, 14))
  await expect.poll(activeId).toBe(list[1]!.id)
  await settled()
  expect(await chrome<string>(`document.querySelector('.dock .sb-cur').__marker ?? 'rebuilt'`)).toBe('kept')
  expect(await chrome<string>(`document.querySelector('.dock .sb-cur').dataset.spaceId`)).toBe(list[1]!.id)
})

test('one strong swipe with a wobbly momentum tail moves exactly one Space (never skips)', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  const n = Math.ceil((w * 0.8) / GAIN / 18)
  const wobble: [number, number][] = [[9, 0], [7, 0], [9, 0], [6, 0], [8, 0], [5, 0], [7, 0], [4, 0], [6, 0], [3, 0], [5, 0], [3, 0], [4, 0], [2, 0], [3, 0], [2, 0], [2, 0], [1, 0], [2, 0], [1, 0], [1, 0], [1, 0]]
  await wheels([...repeat(n, 18), ...wobble])
  await expect.poll(activeId).toBe(list[1]!.id)
  await settled()
  await new Promise((r) => setTimeout(r, 400))
  expect(await acts()).toEqual([list[1]!.id])
  expect(await activeId()).toBe(list[1]!.id)
})

test('the model switches when the fingers lift (page loads during the snap), the sidebar adopts it when the snap ends', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  await app.evaluate(() => {
    const core = (globalThis as any).__lumen.core
    ;(globalThis as any).__actAt = 0
    const o = core.model.activateSpace.bind(core.model)
    core.model.activateSpace = (...a: unknown[]) => {
      if (!(globalThis as any).__actAt) (globalThis as any).__actAt = Date.now()
      return o(...a)
    }
  })
  const n = Math.ceil((w * 0.8) / GAIN / 14)
  const t0 = Date.now()
  await wheels([...repeat(n, 14), [6, 0], [5, 0], [5, 0], [4, 0], [4, 0], [3, 0]])
  const sentAt = Date.now()
  await expect.poll(activeId).toBe(list[1]!.id)
  const actAt = await app.evaluate(() => (globalThis as any).__actAt as number)
  // Switched within the gesture's own events (at lift), not a full snap (380ms) after them.
  expect(actAt - t0).toBeLessThan(sentAt - t0 + 150)
  await settled()
  expect(await chrome<string>(`document.querySelector('.dock .sb-cur').dataset.spaceId`)).toBe(list[1]!.id)
})

test('one swipe moves at most one Space, however long or fast', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  const n = Math.ceil((w * 3) / GAIN / 30) // three column widths, fast
  await wheels([...repeat(n, 30), ...tail(30, 30, 0.88)])
  await new Promise((r) => setTimeout(r, 1200)) // the whole momentum tail has played out
  await expect.poll(activeId).toBe(list[1]!.id)
  await settled()
  await new Promise((r) => setTimeout(r, 300))
  expect(await acts()).toEqual([list[1]!.id])
})

test('an immediate second swipe (no pause, right after the first lands) switches again', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  const n = Math.ceil((w * 0.8) / GAIN / 14)
  // Short coast after the first lift, then the fingers accelerate again straight away.
  const seq: [number, number][] = [...repeat(n, 14), [6, 0], [5, 0], [4, 0], [3, 0], [4, 0], [6, 0], [9, 0], [13, 0], ...repeat(n, 14), [6, 0], [5, 0], [5, 0], [4, 0], [4, 0], [3, 0]]
  await wheels(seq)
  await expect.poll(activeId, { timeout: 3000 }).toBe(list[2]!.id)
  await settled()
  expect(await acts()).toEqual([list[1]!.id, list[2]!.id])
})

test('a slightly diagonal swipe still switches (not mistaken for vertical scrolling)', async () => {
  await goto(0)
  const { w } = await trackPoint()
  const list = await normal()
  const n = Math.ceil((w * 0.8) / GAIN / 14)
  await wheels(repeat(n, 14, 10)) // 1.4 : 1 sideways vs. down
  await expect.poll(activeId).toBe(list[1]!.id)
  await settled()
})
