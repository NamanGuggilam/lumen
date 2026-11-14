import { afterEach, describe, expect, it, vi } from 'vitest'
import { EdgeController, type EdgeEnv } from '../../../src/main/edge/edgeController'
import { clampEdgeWidth } from '../../../src/main/edge/edgeMachine'
import type { EdgeSide, EdgeSideState } from '../../../src/shared/model'

function setup(initial?: Parameters<typeof mk>[0]) {
  return mk(initial)
}
function mk(initial?: { left?: Partial<EdgeSideState>; right?: Partial<EdgeSideState> }) {
  const st = {
    t: 1000,
    cursor: null as { x: number; y: number } | null,
    focused: true,
  }
  const env: EdgeEnv = {
    now: () => st.t,
    cursor: () => st.cursor,
    contentSize: () => ({ width: 1200, height: 800 }),
    windowFocused: () => st.focused,
  }
  const c = new EdgeController({ env, initial })
  const persisted: [EdgeSide, EdgeSideState][] = []
  c.onPersist((s, v) => persisted.push([s, v]))
  /** advance by ms in 10ms ticks */
  const run = (ms: number) => {
    for (let i = 0; i < ms / 10; i++) {
      st.t += 10
      c.tick()
    }
  }
  return { st, c, run, persisted }
}
const L_EDGE = { x: 2, y: 300 }
const L_PANEL = { x: 100, y: 300 }
const MID = { x: 600, y: 300 }
const R_EDGE = { x: 1198, y: 300 }

describe('edge reveal', () => {
  it('brushing past does not reveal', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(60)
    st.cursor = MID
    run(200)
    expect(c.view('left').visible).toBe(false)
  })

  it('dwelling reveals, floating', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(130)
    expect(c.view('left')).toMatchObject({ visible: true, floating: true })
    expect(c.view('right').visible).toBe(false)
  })

  it('hides 150ms after leaving; re-entering cancels', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(130)
    st.cursor = MID
    run(100)
    expect(c.view('left').visible).toBe(true)
    st.cursor = L_PANEL
    run(500)
    expect(c.view('left').visible).toBe(true)
    st.cursor = MID
    run(120)
    expect(c.view('left').visible).toBe(true)
    run(50)
    expect(c.view('left').visible).toBe(false)
  })

  it('pointerInside keeps it open', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(130)
    c.pointerInside('left', true)
    st.cursor = MID
    run(1000)
    expect(c.view('left').visible).toBe(true)
    c.pointerInside('left', false)
    run(350)
    expect(c.view('left').visible).toBe(false)
  })

  for (const reason of ['drag', 'typing', 'menu', 'rename']) {
    it(`hold "${reason}" blocks hiding and releases`, () => {
      const { st, c, run } = setup()
      st.cursor = L_EDGE
      run(130)
      c.hold('left', reason, true)
      st.cursor = MID
      run(2000)
      expect(c.view('left').visible).toBe(true)
      c.hold('left', reason, false)
      run(120)
      expect(c.view('left').visible).toBe(true)
      run(50)
      expect(c.view('left').visible).toBe(false)
    })
  }

  it('holds are ref-counted per reason', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(130)
    c.hold('left', 'menu', true)
    c.hold('left', 'menu', true)
    c.hold('left', 'drag', true)
    st.cursor = MID
    c.hold('left', 'menu', false)
    c.hold('left', 'drag', false)
    run(1000)
    expect(c.view('left').visible).toBe(true)
    c.hold('left', 'menu', false)
    run(350)
    expect(c.view('left').visible).toBe(false)
  })

  it('holds are per side', () => {
    const { st, c, run } = setup()
    st.cursor = R_EDGE
    run(130)
    c.hold('left', 'menu', true)
    st.cursor = MID
    run(400)
    expect(c.view('right').visible).toBe(false)
  })

  it('pinned never hides and never floats', () => {
    const { st, c, run } = setup({ left: { mode: 'pinned' } })
    st.cursor = MID
    run(2000)
    expect(c.view('left')).toMatchObject({ visible: true, floating: false, mode: 'pinned' })
  })

  it('reveals even when Lumen is not the active app (resting at the edge)', () => {
    const { st, c, run } = setup()
    st.focused = false
    st.cursor = L_EDGE
    run(200)
    expect(c.view('left').visible).toBe(true)
  })

  it('dismiss (another overlay replaced the sidebar) drops the reveal and its holds; the edge reveals again', () => {
    const { st, c, run } = setup()
    st.cursor = L_EDGE
    run(200)
    c.hold('left', 'space-settings', true)
    expect(c.view('left').visible).toBe(true)
    st.cursor = { x: 120, y: L_EDGE.y } // over where the sidebar was: would keep a stale reveal alive
    c.dismiss('left', 'replaced:palette')
    run(500)
    expect(c.view('left').visible).toBe(false)
    st.cursor = L_EDGE
    run(200)
    expect(c.view('left').visible).toBe(true)
  })

  it('cursor outside window (null) never reveals', () => {
    const { c, run } = setup()
    run(500)
    expect(c.view('left').visible).toBe(false)
  })

  it('right edge reveals independently', () => {
    const { st, c, run } = setup()
    st.cursor = R_EDGE
    run(130)
    expect(c.view('right').floating).toBe(true)
    expect(c.view('left').floating).toBe(false)
  })
})

describe('keyboard', () => {
  it('cycles hidden -> peek -> pinned -> hidden', () => {
    const { st, c, run, persisted } = setup()
    st.cursor = MID
    c.toggle('left')
    expect(c.view('left')).toMatchObject({ visible: true, floating: true, mode: 'auto' })
    run(1000) // peek is sticky while the cursor is elsewhere
    expect(c.view('left').floating).toBe(true)
    c.toggle('left')
    expect(c.view('left')).toMatchObject({ visible: true, floating: false, mode: 'pinned' })
    c.toggle('left')
    expect(c.view('left')).toMatchObject({ visible: false, mode: 'auto' })
    expect(persisted.map(([, v]) => v.mode)).toEqual(['pinned', 'auto'])
  })

  it('peek hides after hover enters and leaves', () => {
    const { st, c, run } = setup()
    st.cursor = MID
    c.toggle('left')
    st.cursor = L_PANEL
    run(50)
    st.cursor = MID
    run(350)
    expect(c.view('left').visible).toBe(false)
  })

  it('holding the key peeks and key-up hides', () => {
    const { st, c, run } = setup({ left: { mode: 'pinned' } })
    st.cursor = MID
    c.keyDown('left', false) // pinned -> auto hidden
    expect(c.view('left').visible).toBe(false)
    c.keyDown('left', true)
    run(500)
    expect(c.view('left').floating).toBe(true)
    c.keyUp('left')
    expect(c.view('left').visible).toBe(false)
  })

  it('held press from a hidden state peeks then hides on key-up', () => {
    const { st, c, run } = setup()
    st.cursor = MID
    c.keyDown('right', false)
    c.keyDown('right', true)
    run(200)
    c.keyUp('right')
    expect(c.view('right').visible).toBe(false)
  })

  it('key-up stays open if hovered or held', () => {
    const { st, c, run } = setup({ left: { mode: 'pinned' } })
    st.cursor = MID
    c.keyDown('left', false)
    c.keyDown('left', true)
    c.hold('left', 'menu', true)
    c.keyUp('left')
    run(50)
    expect(c.view('left').visible).toBe(true)
  })

  it('sides cycle independently', () => {
    const { c } = setup()
    c.toggle('right')
    expect(c.view('right').floating).toBe(true)
    expect(c.view('left').visible).toBe(false)
  })
})

describe('forceHidden', () => {
  it('treats pinned as hidden but edge reveal still works', () => {
    const { st, c, run } = setup({ left: { mode: 'pinned' } })
    c.forceHidden(true)
    expect(c.view('left')).toMatchObject({ visible: false, mode: 'pinned' })
    st.cursor = L_EDGE
    run(130)
    expect(c.view('left')).toMatchObject({ visible: true, floating: true })
    st.cursor = MID
    run(350)
    expect(c.view('left').visible).toBe(false)
    c.forceHidden(false)
    expect(c.view('left')).toMatchObject({ visible: true, floating: false })
  })

  it('shortcut only peeks while forced and never changes mode', () => {
    const { c, persisted } = setup()
    c.forceHidden(true)
    c.toggle('left')
    expect(c.view('left').floating).toBe(true)
    c.toggle('left')
    expect(c.view('left').visible).toBe(false)
    expect(persisted).toEqual([])
  })
})

describe('width and persistence', () => {
  it('clamps per side', () => {
    expect(clampEdgeWidth('left', 100)).toBe(180)
    expect(clampEdgeWidth('left', 900)).toBe(480)
    expect(clampEdgeWidth('right', 100)).toBe(280)
    expect(clampEdgeWidth('right', 900)).toBe(900) // the 60%-of-window cap is applied at layout
    const { c } = setup({ right: { width: 9999 } })
    expect(c.view('right').width).toBe(2400)
  })

  it('persists only on mode/width change', () => {
    const { st, c, run, persisted } = setup()
    st.cursor = L_EDGE
    run(130) // reveal: no persist
    c.hold('left', 'menu', true)
    c.hold('left', 'menu', false)
    expect(persisted).toEqual([])
    c.setWidth('left', 300)
    c.setWidth('left', 300) // no-op
    c.setWidth('left', 50) // clamps to 180
    c.setMode('right', 'pinned')
    c.setMode('right', 'pinned') // no-op
    expect(persisted).toEqual([
      ['left', { mode: 'auto', width: 300 }],
      ['left', { mode: 'auto', width: 180 }],
      ['right', { mode: 'pinned', width: 360 }],
    ])
  })

  it('onChange fires on view changes only', () => {
    const { st, c, run } = setup()
    const seen: string[] = []
    c.onChange((s, v) => seen.push(`${s}:${v.visible}`))
    st.cursor = L_EDGE
    run(130)
    run(100)
    st.cursor = MID
    run(400)
    expect(seen).toEqual(['left:true', 'left:false'])
  })
})

describe('event-driven pointer', () => {
  afterEach(() => vi.useRealTimers())
  function evSetup() {
    vi.useFakeTimers()
    const st = { t: 1000, cursor: MID as { x: number; y: number } | null }
    const env: EdgeEnv = { now: () => st.t, cursor: () => st.cursor, contentSize: () => ({ width: 1200, height: 800 }), windowFocused: () => true }
    const c = new EdgeController({ env })
    c.start()
    // Move the clock and the timers together, 1ms at a time.
    const advance = (ms: number) => {
      for (let i = 0; i < ms; i++) {
        st.t += 1
        vi.advanceTimersByTime(1)
      }
    }
    return { st, c, advance }
  }

  it('a pointer resting at the edge reveals after the 100ms resting delay (exact timer, no poll in the path)', () => {
    const { c, advance } = evSetup()
    c.pointer(L_EDGE)
    expect(c.view('left').visible).toBe(false)
    advance(99)
    expect(c.view('left').visible).toBe(false)
    advance(1)
    expect(c.view('left')).toMatchObject({ visible: true, floating: true })
  })

  it('a fast flick toward the edge reveals on the same event', () => {
    const { c, advance } = evSetup()
    c.pointer({ x: 80, y: 300 })
    advance(8)
    c.pointer({ x: 40, y: 300 }) // 5 px/ms
    advance(8)
    c.pointer({ x: 1, y: 300 })
    expect(c.view('left').visible).toBe(true)
  })

  it('even a slow move toward the edge reveals at once (0 ms)', () => {
    const { c, advance } = evSetup()
    c.pointer({ x: 12, y: 300 })
    advance(20)
    c.pointer({ x: 2, y: 300 }) // 0.5 px/ms toward the edge
    expect(c.view('left').visible).toBe(true)
  })

  it('sliding along the edge is ignored; resting there afterwards reveals after the delay', () => {
    const { c, advance } = evSetup()
    c.pointer({ x: 2, y: 100 })
    for (let y = 108; y <= 300; y += 8) {
      advance(8)
      c.pointer({ x: 2, y }) // 1 px/ms along the edge, no approach
      expect(c.view('left').visible).toBe(false)
    }
    advance(99)
    expect(c.view('left').visible).toBe(false)
    advance(1)
    expect(c.view('left').visible).toBe(true)
  })

  it('a diagonal move that is mostly toward the edge still reveals at once', () => {
    const { c, advance } = evSetup()
    c.pointer({ x: 60, y: 300 })
    advance(10)
    c.pointer({ x: 4, y: 320 }) // 5.6 px/ms toward, 2 px/ms along
    expect(c.view('left').visible).toBe(true)
  })

  it('leaving starts the 150ms hide on the event, not on a poll', () => {
    const { c, advance } = evSetup()
    c.pointer(L_EDGE)
    advance(100)
    c.pointer(MID)
    advance(149)
    expect(c.view('left').visible).toBe(true)
    advance(1)
    expect(c.view('left').visible).toBe(false)
  })

  it('right edge flick works the same way', () => {
    const { c, advance } = evSetup()
    c.pointer({ x: 1120, y: 300 })
    advance(8)
    c.pointer({ x: 1198, y: 300 })
    expect(c.view('right').visible).toBe(true)
  })

  it('when events go quiet, the fallback poll reads the real cursor (e.g. it left the window)', () => {
    const { st, c, advance } = evSetup()
    c.pointer(L_EDGE)
    advance(100)
    expect(c.view('left').visible).toBe(true)
    c.pointer({ x: 150, y: 300 }) // last seen mid-column (not at the sidebar's own edge)
    st.cursor = null // OS says: outside the window; no more events arrive
    advance(300 + 100 + 150 + 100)
    expect(c.view('left').visible).toBe(false)
  })
})

describe('forgiving exits (settings.edges.leaveMarginPx, overshooting the edge)', () => {
  afterEach(() => vi.useRealTimers())
  function setup(leaveMarginPx: number) {
    vi.useFakeTimers()
    const st = { t: 1000, cursor: MID as { x: number; y: number } | null }
    const env: EdgeEnv = { now: () => st.t, cursor: () => st.cursor, contentSize: () => ({ width: 1200, height: 800 }), windowFocused: () => true }
    const c = new EdgeController({ env, timing: () => ({ revealDelayMs: 100, hideDelayMs: 400, hotZonePx: 6, flickPxPerMs: 0.05, leaveMarginPx }) })
    c.start()
    const advance = (ms: number) => {
      for (let i = 0; i < ms; i++) {
        st.t += 1
        vi.advanceTimersByTime(1)
      }
    }
    return { st, c, advance }
  }
  it('a pointer just past the card edge keeps it open; far away hides after the hide delay', () => {
    const { st, c, advance } = setup(32)
    st.cursor = L_EDGE
    c.pointer(L_EDGE)
    advance(100)
    expect(c.view('left').visible).toBe(true)
    const w = c.view('left').width
    st.cursor = { x: w + 20, y: 300 }
    c.pointer(st.cursor) // 20px past the column: inside the margin
    advance(1000)
    expect(c.view('left').visible).toBe(true)
    st.cursor = { x: w + 200, y: 300 }
    c.pointer(st.cursor)
    advance(399)
    expect(c.view('left').visible).toBe(true)
    advance(1)
    expect(c.view('left').visible).toBe(false)
  })
  it('leaving the window through the sidebar edge (overshoot) keeps it open until the pointer comes back elsewhere', () => {
    const { st, c, advance } = setup(32)
    c.pointer(L_EDGE)
    advance(100)
    c.pointer({ x: 1, y: 300 })
    st.cursor = null // the real cursor is outside the window by the time the leave arrives
    c.pointer(null, { leaving: { x: 0, y: 300 } })
    advance(2000)
    expect(c.view('left').visible).toBe(true)
    st.cursor = { x: 700, y: 300 }
    c.pointer(st.cursor)
    advance(400)
    expect(c.view('left').visible).toBe(false)
  })
})

describe('approach zone (edges.approachZonePx)', () => {
  afterEach(() => vi.useRealTimers())
  function setup(approachZonePx: number, approachFlickPxPerMs?: number) {
    vi.useFakeTimers()
    const st = { t: 1000, cursor: MID as { x: number; y: number } | null }
    const env: EdgeEnv = { now: () => st.t, cursor: () => st.cursor, contentSize: () => ({ width: 1200, height: 800 }), windowFocused: () => true }
    const c = new EdgeController({ env, timing: () => ({ revealDelayMs: 40, hideDelayMs: 320, hotZonePx: 10, flickPxPerMs: 0.05, leaveMarginPx: 32, approachZonePx, approachFlickPxPerMs }) })
    c.start()
    const advance = (ms: number) => {
      for (let i = 0; i < ms; i++) {
        st.t += 1
        vi.advanceTimersByTime(1)
      }
    }
    return { st, c, advance }
  }
  it('heading left within the zone reveals at once, before the thin strip', () => {
    const { c, advance } = setup(32)
    c.pointer({ x: 120, y: 300 })
    advance(8)
    c.pointer({ x: 70, y: 300 })
    advance(8)
    c.pointer({ x: 28, y: 300 }) // 28px from the edge, moving left fast
    expect(c.view('left').visible).toBe(true)
  })
  it('a slow drift toward the edge inside the zone does not reveal (working near the page edge); the strip still does', () => {
    // From the owner's trace: 0.1-1 px/ms, 20-32px from the edge, after seconds spent near the page's left.
    const { c, advance } = setup(32, 1.5)
    let x = 44
    c.pointer({ x, y: 300 })
    while (x > 12) { // 36, 28, 20, 12: all outside the 10px strip
      advance(16)
      x -= 8 // 0.5 px/ms
      c.pointer({ x, y: 300 })
      expect(c.view('left').visible, `x=${x}`).toBe(false)
    }
    advance(16)
    c.pointer({ x: 4, y: 300 }) // into the hot strip, still moving left: reveals as before
    expect(c.view('left').visible).toBe(true)
  })
  it('a real reach (2.5+ px/ms) still reveals from the zone with the speed threshold on', () => {
    const { c, advance } = setup(32, 1.5)
    c.pointer({ x: 300, y: 300 })
    advance(16)
    c.pointer({ x: 160, y: 300 })
    advance(16)
    c.pointer({ x: 28, y: 300 })
    expect(c.view('left').visible).toBe(true)
  })
  it('a flick that crosses the strip between events and leaves the window still reveals', () => {
    const { st, c, advance } = setup(32)
    st.cursor = null // where the real cursor is when the leave arrives
    c.pointer({ x: 90, y: 300 })
    advance(8)
    c.pointer({ x: 40, y: 300 }) // outside the zone yet
    advance(8)
    c.pointer(null, { leaving: { x: -3, y: 300 } }) // next event: already out of the window
    expect(c.view('left').visible).toBe(true)
  })
  it('a flick from far away that leaves the window just past the edge reveals (the real cursor reads as the edge)', () => {
    const { st, c, advance } = setup(32)
    c.pointer({ x: 160, y: 300 }) // resting well inside: no speed sample near the edge
    advance(200)
    st.cursor = { x: 0, y: 300 } // env clamps a cursor just past the window's edge to the edge
    c.pointer(null, { leaving: { x: 150, y: 300 } })
    advance(60)
    expect(c.view('left').visible).toBe(true)
  })
  it('sliding along the edge inside the zone does not reveal', () => {
    const { c, advance } = setup(32)
    c.pointer({ x: 25, y: 100 })
    for (let y = 110; y <= 300; y += 10) {
      advance(8)
      c.pointer({ x: 25, y })
    }
    expect(c.view('left').visible).toBe(false)
  })
  it('moving away from the edge inside the zone does not reveal', () => {
    const { c, advance } = setup(32)
    c.pointer({ x: 12, y: 300 })
    advance(8)
    c.pointer({ x: 30, y: 300 })
    expect(c.view('left').visible).toBe(false)
  })
  it('leaving the window through the far side does not reveal the left sidebar', () => {
    const { c, advance } = setup(32)
    c.pointer({ x: 1100, y: 300 })
    advance(8)
    c.pointer(null, { leaving: { x: 1203, y: 300 } })
    expect(c.view('left').visible).toBe(false)
  })
})
