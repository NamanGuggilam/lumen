import { describe, expect, it } from 'vitest'
import { createNavSwipe, NAV_SWIPE, type NavSwipeMsg } from '../../src/shared/navSwipe'

/** Fingers moving at `v` px per 16ms frame for `frames`, then a decaying momentum tail. */
function gesture(nav: ReturnType<typeof createNavSwipe>, v: number, frames: number, t0: number, canScroll = false) {
  const out: NavSwipeMsg[] = []
  let t = t0
  const push = (dx: number) => {
    const m = nav.push(dx, 0, t, () => canScroll)
    if (m) out.push(m)
    t += 16
  }
  for (let i = 0; i < frames; i++) push(v)
  let m = v
  for (let i = 0; i < 12; i++) push((m *= 0.8))
  const f = nav.flush()
  if (f) out.push(f)
  return { out, t }
}

describe('navSwipe', () => {
  it('fingers right far enough: progress toward back, then commit back', () => {
    const { out } = gesture(createNavSwipe(), -12, 20, 0)
    expect(out.some((m) => m.kind === 'progress' && m.dir === 'back')).toBe(true)
    expect(out.at(-1)).toEqual({ kind: 'end', dir: 'back', commit: true })
  })
  it('fingers left: forward', () => {
    const { out } = gesture(createNavSwipe(), 12, 20, 0)
    expect(out.at(-1)).toEqual({ kind: 'end', dir: 'forward', commit: true })
  })
  it('a short nudge springs back without navigating', () => {
    const nav = createNavSwipe()
    const out: NavSwipeMsg[] = []
    for (let i = 0; i < 6; i++) {
      const m = nav.push(-4, 0, i * 16, () => false)
      if (m) out.push(m)
    }
    const f = nav.flush()
    if (f) out.push(f)
    expect(out.at(-1)).toMatchObject({ kind: 'end', commit: false })
  })
  it('a quick short flick (under the fling distance) does not navigate', () => {
    const { out } = gesture(createNavSwipe(), -12, 3, 0)
    expect(out.filter((m) => m.kind === 'end' && m.commit)).toHaveLength(0)
  })
  it('ignores the gesture when the page can scroll that way', () => {
    const { out } = gesture(createNavSwipe(), -12, 20, 0, true)
    expect(out).toEqual([])
  })
  it('vertical scrolling never navigates', () => {
    const nav = createNavSwipe()
    const out: NavSwipeMsg[] = []
    for (let i = 0; i < 30; i++) {
      const m = nav.push(-1, 20, i * 16, () => false)
      if (m) out.push(m)
    }
    expect(out).toEqual([])
  })
  it('progress is 0..1 of the commit distance and throttled', () => {
    const { out } = gesture(createNavSwipe(), -6, 40, 0)
    const p = out.filter((m) => m.kind === 'progress') as Extract<NavSwipeMsg, { kind: 'progress' }>[]
    expect(p.every((m) => m.amount >= 0 && m.amount <= 1)).toBe(true)
    for (let i = 1; i < p.length; i++) expect(Math.abs(p[i]!.amount - p[i - 1]!.amount)).toBeGreaterThanOrEqual(NAV_SWIPE.progressStep - 1e-9)
  })
  it('one gesture navigates once; the next gesture works again', () => {
    const nav = createNavSwipe()
    const a = gesture(nav, -12, 20, 0)
    const b = gesture(nav, -12, 20, a.t + 400)
    expect(a.out.filter((m) => m.kind === 'end' && m.commit)).toHaveLength(1)
    expect(b.out.filter((m) => m.kind === 'end' && m.commit)).toHaveLength(1)
  })
})
