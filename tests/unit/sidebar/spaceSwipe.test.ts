import { describe, expect, it } from 'vitest'
import { createSpaceSwipe, renderPos, rubberBand, snapTarget, SPACE_SWIPE, type SwipeCtx, type SwipeUpdate } from '../../../src/shared/spaceSwipe'

/** The original 1:1 tuning: the mechanics tests below pin it explicitly; the lighter defaults are tested at the end. */
const CLASSIC = { gain: 1, snapDistance: 0.5, lockDistance: 10, flingVelocity: 0.4, flingMinDistance: 16 }

const W = 300
const both: SwipeCtx = { hasPrev: true, hasNext: true, width: W }
const FRAME = 16

/** Finger phase: `n` events of `dx` px (dy optional), one per frame, starting at `t0`. Returns every update. */
function fingers(m: ReturnType<typeof createSpaceSwipe>, n: number, dx: number, t0: number, ctx = both, dy = 0): { ups: SwipeUpdate[]; t: number } {
  const ups: SwipeUpdate[] = []
  let t = t0
  for (let i = 0; i < n; i++) ups.push(m.push(dx, dy, (t += FRAME), ctx))
  return { ups, t }
}
/** Momentum phase: deltas decaying geometrically after the fingers lift. */
function momentum(m: ReturnType<typeof createSpaceSwipe>, from: number, t0: number, ctx = both, ratio = 0.9, n = 20): SwipeUpdate[] {
  const ups: SwipeUpdate[] = []
  let t = t0
  let d = from
  for (let i = 0; i < n; i++) ups.push(m.push((d *= ratio), 0, (t += FRAME), ctx))
  return ups
}
const released = (ups: SwipeUpdate[]) => ups.filter((u) => u.release)

describe('rubber band', () => {
  it('is 0 at 0, monotonic, and never exceeds the max stretch', () => {
    const o = SPACE_SWIPE
    expect(rubberBand(0, o.edgeMaxStretch, o.edgeStiffness)).toBe(0)
    let prev = 0
    for (const x of [0.05, 0.1, 0.3, 1, 5, 100]) {
      const y = rubberBand(x, o.edgeMaxStretch, o.edgeStiffness)
      expect(y).toBeGreaterThan(prev)
      expect(y).toBeLessThan(o.edgeMaxStretch)
      prev = y
    }
  })
  it('resists: the stretch grows slower than the finger', () => {
    const y = rubberBand(0.2, SPACE_SWIPE.edgeMaxStretch, SPACE_SWIPE.edgeStiffness)
    expect(y).toBeLessThan(0.2)
  })
})

describe('renderPos', () => {
  it('follows 1:1 inside the sequence and clamps at one Space', () => {
    expect(renderPos(0.4, both)).toBeCloseTo(0.4)
    expect(renderPos(-0.7, both)).toBeCloseTo(-0.7)
    expect(renderPos(3, both)).toBe(1)
    expect(renderPos(-3, both)).toBe(-1)
  })
  it('rubber-bands past the first and last Space', () => {
    const first = { hasPrev: false, hasNext: true }
    const last = { hasPrev: true, hasNext: false }
    expect(renderPos(-0.5, first)).toBeLessThan(0)
    expect(renderPos(-0.5, first)).toBeGreaterThan(-SPACE_SWIPE.edgeMaxStretch)
    expect(renderPos(0.5, last)).toBeGreaterThan(0)
    expect(renderPos(0.5, last)).toBeLessThan(SPACE_SWIPE.edgeMaxStretch)
    expect(renderPos(0.5, first)).toBeCloseTo(0.5) // toward the existing neighbour: free
  })
})

describe('snapTarget', () => {
  it('goes to whichever Space is mostly showing', () => {
    expect(snapTarget(0.51, 0, W, both, CLASSIC)).toBe(1)
    expect(snapTarget(0.49, 0, W, both, CLASSIC)).toBe(0)
    expect(snapTarget(-0.6, 0, W, both, CLASSIC)).toBe(-1)
    expect(snapTarget(-0.2, 0, W, both, CLASSIC)).toBe(0)
  })
  it('a fast flick advances even when short', () => {
    expect(snapTarget(0.2, 0.9, W, both, CLASSIC)).toBe(1)
    expect(snapTarget(-0.2, -0.9, W, both, CLASSIC)).toBe(-1)
  })
  it('a slow drag of the same length springs back', () => {
    expect(snapTarget(0.2, 0.1, W, both, CLASSIC)).toBe(0)
  })
  it('a flick needs some travel, and a flick back cancels a past-half drag', () => {
    expect(snapTarget(0.02, 0.9, W, both, CLASSIC)).toBe(0)
    expect(snapTarget(0.6, -0.9, W, both, CLASSIC)).toBe(0)
  })
  it('never advances past the ends', () => {
    expect(snapTarget(0.8, 0.9, W, { hasPrev: true, hasNext: false }, CLASSIC)).toBe(0)
    expect(snapTarget(-0.8, -0.9, W, { hasPrev: false, hasNext: true }, CLASSIC)).toBe(0)
  })
})

describe('gesture model', () => {
  it('stays undecided under the lock distance, then locks horizontal and follows the fingers 1:1', () => {
    const m = createSpaceSwipe(CLASSIC)
    const a = m.push(3, 0, 16, both)
    expect(a.consume).toBe(false)
    expect(a.pos).toBeUndefined()
    const b = m.push(12, 1, 32, both)
    expect(b.started).toBe(true)
    expect(b.consume).toBe(true)
    expect(b.pos).toBeCloseTo(15 / W)
    const c = m.push(30, 0, 48, both)
    expect(c.started).toBeFalsy()
    expect(c.pos).toBeCloseTo(45 / W)
  })
  it('negative deltaX moves toward the previous Space', () => {
    const m = createSpaceSwipe(CLASSIC)
    const { ups } = fingers(m, 5, -10, 0)
    expect(ups[ups.length - 1]!.pos).toBeCloseTo(-50 / W)
  })
  it('axis lock: a vertical scroll is never consumed, even if it drifts sideways', () => {
    const m = createSpaceSwipe(CLASSIC)
    let t = 0
    for (let i = 0; i < 40; i++) {
      const u = m.push(i > 10 ? 14 : 1, 12, (t += FRAME), both)
      expect(u.consume).toBe(false)
      expect(u.pos).toBeUndefined()
      expect(u.release).toBeUndefined()
    }
    expect(m.flush()).toBeNull()
  })
  it('a new gesture after a gap can lock a different axis', () => {
    const m = createSpaceSwipe(CLASSIC)
    fingers(m, 5, 0, 0, both, 12)
    const u = m.push(20, 0, 1000, both)
    expect(u.consume).toBe(true)
  })
  it('a lone Space (no neighbours) never starts a swipe', () => {
    const m = createSpaceSwipe(CLASSIC)
    const { ups } = fingers(m, 8, 15, 0, { hasPrev: false, hasNext: false, width: W })
    expect(ups.every((u) => !u.consume)).toBe(true)
  })

  it('ends on a gap: a drag past half snaps to the neighbour', () => {
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 12, 20, 0) // 240 px, slow-ish
    f.ups.forEach((u) => expect(u.release).toBeUndefined())
    expect(m.flush()!.release!.target).toBe(1)
  })
  it('a slow small drag springs back', () => {
    const m = createSpaceSwipe(CLASSIC)
    fingers(m, 10, 4, 0) // 40 px at 0.25 px/ms
    const r = m.flush()!.release!
    expect(r.target).toBe(0)
    expect(r.velocity).toBeLessThan(CLASSIC.flingVelocity)
  })
  it('a short fast flick advances (release by momentum)', () => {
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 3, 14, 0) // 42 px at ~0.9 px/ms
    const ups = momentum(m, 14, f.t)
    const rel = released(ups)
    expect(rel).toHaveLength(1)
    expect(rel[0]!.release!.target).toBe(1)
    expect(rel[0]!.release!.velocity).toBeGreaterThan(SPACE_SWIPE.flingVelocity)
  })
  it('momentum releases the instant it starts and the tail is swallowed without moving the track', () => {
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 8, 16, 0) // 128 px
    const ups = momentum(m, 16, f.t, both, 0.9, 30)
    const idx = ups.findIndex((u) => u.release)
    expect(idx).toBeGreaterThanOrEqual(0)
    expect(idx).toBeLessThan(SPACE_SWIPE.momentumRun + 1)
    for (const u of ups.slice(idx + 1)) {
      expect(u.consume).toBe(true)
      expect(u.pos).toBeUndefined()
      expect(u.release).toBeUndefined()
    }
    expect(m.flush()).toBeNull()
  })
  it('noisy finger deltas are not mistaken for momentum', () => {
    const m = createSpaceSwipe(CLASSIC)
    const ds = [12, 18, 9, 21, 14, 8, 19, 11, 16, 7, 20, 13]
    let t = 0
    for (const d of ds) expect(m.push(d, 0, (t += FRAME), both).release).toBeUndefined()
  })
  it('a fresh touch (the fingers land again: small deltas that ramp up) after the tail starts a new gesture', () => {
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 8, 16, 0)
    const tail = momentum(m, 16, f.t, both, 0.7, 8) // decays to ~1-2px
    expect(released(tail)).toHaveLength(1)
    let t = f.t + 8 * FRAME
    let started = false
    for (const d of [-2, -4, -7, -11, -16, -16]) if (m.push(d, 0, (t += FRAME), both).started) started = true
    expect(started || m.phase === 'tracking').toBe(true)
  })
  it('one long drag with merged events (30, 60, 30, 90…) after a release never starts a second gesture', () => {
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 8, 16, 0)
    momentum(m, 16, f.t, both, 0.9, 5)
    expect(m.phase).toBe('released')
    let t = f.t + 5 * FRAME
    for (const d of [-30, -60, -30, -90, -30, -45, -60, -90, -30, -60]) m.push(d, 0, (t += FRAME), both)
    expect(m.phase).toBe('released')
  })
  it('rubber-bands at the first Space and never targets a neighbour that does not exist', () => {
    const first: SwipeCtx = { hasPrev: false, hasNext: true, width: W }
    const m = createSpaceSwipe(CLASSIC)
    const { ups } = fingers(m, 10, -20, 0, first) // 200 px the wrong way
    const last = ups[ups.length - 1]!
    expect(last.pos).toBeLessThan(0)
    expect(last.pos!).toBeGreaterThan(-SPACE_SWIPE.edgeMaxStretch)
    const r = m.flush()!.release!
    expect(r.target).toBe(0)
    expect(r.from).toBeLessThan(0)
  })
  it('a fast flick past the last Space springs back too', () => {
    const lastCtx: SwipeCtx = { hasPrev: true, hasNext: false, width: W }
    const m = createSpaceSwipe(CLASSIC)
    const f = fingers(m, 4, 20, 0, lastCtx)
    const rel = released(momentum(m, 20, f.t, lastCtx))
    expect(rel[0]!.release!.target).toBe(0)
  })
  it('release offset equals the last rendered offset (the snap animation starts where the fingers were)', () => {
    const m = createSpaceSwipe(CLASSIC)
    const { ups } = fingers(m, 6, 15, 0)
    const lastPos = ups[ups.length - 1]!.pos!
    expect(m.flush()!.release!.from).toBeCloseTo(lastPos)
  })
})

describe('momentum with repeated integer deltas (real macOS)', () => {
  it('a decaying tail like 6,5,5,4,4,3,3 releases within a few events, not when the tail ends', async () => {
    const { createSpaceSwipe } = await import('../../../src/shared/spaceSwipe')
    const m = createSpaceSwipe(CLASSIC)
    const ctx = { hasPrev: true, hasNext: true, width: 248 }
    let t = 0
    for (let i = 0; i < 12; i++) m.push(-14, 0, (t += 16), ctx) // fingers dragging
    const tail = [-6, -5, -5, -4, -4, -3, -3, -2, -2, -2, -1, -1, -1]
    let releasedAt = -1
    tail.forEach((d, i) => {
      const u = m.push(d, 0, (t += 16), ctx)
      if (u.release && releasedAt < 0) releasedAt = i
    })
    expect(releasedAt).toBeGreaterThanOrEqual(0)
    expect(releasedAt).toBeLessThanOrEqual(5)
  })
  it('a steady drag with repeated equal deltas does not release', async () => {
    const { createSpaceSwipe } = await import('../../../src/shared/spaceSwipe')
    const m = createSpaceSwipe(CLASSIC)
    const ctx = { hasPrev: true, hasNext: true, width: 248 }
    let t = 0
    let released = false
    for (let i = 0; i < 20; i++) if (m.push(-8, 0, (t += 16), ctx).release) released = true
    expect(released).toBe(false)
  })
})

describe('chaining swipes (no waiting out the momentum tail)', () => {
  const ctx = { hasPrev: true, hasNext: true, width: 248 }
  async function released() {
    const { createSpaceSwipe } = await import('../../../src/shared/spaceSwipe')
    const m = createSpaceSwipe(CLASSIC)
    let t = 0
    for (let i = 0; i < 12; i++) m.push(-14, 0, (t += 16), ctx)
    for (const d of [-6, -5, -5, -4, -4]) m.push(d, 0, (t += 16), ctx)
    expect(m.phase).toBe('released')
    return { m, t: () => (t += 16) }
  }
  it('a plain decaying tail (repeats included) stays swallowed', async () => {
    const { m, t } = await released()
    for (const d of [-3, -3, -2, -2, -2, -1, -1]) expect(m.push(d, 0, t(), ctx).consume).toBe(true)
    expect(m.phase).toBe('released')
  })
  it('a wobbly momentum tail (5, 4, 6, 3, 5…) never becomes a second swipe (no skipped Space)', async () => {
    const { m, t } = await released()
    for (const d of [-3, -5, -4, -6, -3, -5, -2, -4, -2, -3, -1, -2, -1]) m.push(d, 0, t(), ctx)
    expect(m.phase).toBe('released')
  })
  it('an immediate second swipe (clearly rising deltas right after the lift) starts at once: no cooldown', async () => {
    const { m, t } = await released()
    m.push(-3, 0, t(), ctx)
    m.push(-4, 0, t(), ctx)
    m.push(-6, 0, t(), ctx)
    m.push(-9, 0, t(), ctx)
    expect(m.phase).not.toBe('released')
  })
  it('reversing direction during the tail starts a new swipe at once (going back)', async () => {
    const { m, t } = await released()
    m.push(-3, 0, t(), ctx)
    m.push(4, 0, t(), ctx)
    expect(m.phase).not.toBe('released')
  })
})

describe('default tuning (owner: a little resistance; the move between Spaces should not feel too fast)', () => {
  it('lands on the neighbour from 55%, only a firm flick with real travel advances', async () => {
    const { snapTarget, SPACE_SWIPE } = await import('../../../src/shared/spaceSwipe')
    const both = { hasPrev: true, hasNext: true }
    expect(snapTarget(0.56, 0, 248, both)).toBe(1)
    expect(snapTarget(0.5, 0, 248, both)).toBe(0)
    expect(snapTarget(0.15, 0.6, 248, both)).toBe(1) // ~37px at 0.6 px/ms
    expect(snapTarget(0.1, 0.6, 248, both)).toBe(0) // too little travel
    expect(snapTarget(0.15, 0.4, 248, both)).toBe(0) // too slow
    expect(SPACE_SWIPE.gain).toBeLessThanOrEqual(1)
  })
  it('content moves gain × finger travel (slightly under 1:1)', async () => {
    const { createSpaceSwipe, SPACE_SWIPE } = await import('../../../src/shared/spaceSwipe')
    const m = createSpaceSwipe()
    const ctx = { hasPrev: true, hasNext: true, width: 248 }
    let t = 0
    let pos = 0
    for (let i = 0; i < 10; i++) {
      const u = m.push(-5, 0, (t += 16), ctx)
      if (u.pos !== undefined) pos = u.pos
    }
    expect(pos * 248).toBeCloseTo(-50 * SPACE_SWIPE.gain, 0)
  })
})
