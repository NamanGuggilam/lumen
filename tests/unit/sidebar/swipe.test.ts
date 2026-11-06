import { describe, expect, it } from 'vitest'
import { createSwipeDetector } from '../../../src/renderer/src/chrome/sidebar/swipe'

describe('swipe detector', () => {
  it('fires once after threshold for a horizontal gesture', () => {
    const d = createSwipeDetector({ threshold: 60 })
    let t = 0
    const fired: number[] = []
    for (let i = 0; i < 20; i++) {
      const r = d.push(10, 1, (t += 16))
      if (r.direction) fired.push(r.direction)
      if (i > 0) expect(r.consumed).toBe(true)
    }
    expect(fired).toEqual([1])
  })
  it('negative deltaX goes previous', () => {
    const d = createSwipeDetector({ threshold: 40 })
    let dir = 0
    for (let i = 0; i < 10; i++) dir = d.push(-10, 0, i * 16).direction || dir
    expect(dir).toBe(-1)
  })
  it('ignores vertical-dominant scrolls, even if they later drift sideways', () => {
    const d = createSwipeDetector({ threshold: 40 })
    let t = 0
    for (let i = 0; i < 30; i++) {
      const r = d.push(i > 10 ? 15 : 1, 12, (t += 16))
      expect(r.direction).toBe(0)
      expect(r.consumed).toBe(false)
    }
  })
  it('momentum does not re-fire; an idle gap re-arms', () => {
    const d = createSwipeDetector({ threshold: 30, idleMs: 100 })
    let n = 0
    let t = 0
    for (let i = 0; i < 40; i++) n += d.push(8, 0, (t += 16)).direction ? 1 : 0
    expect(n).toBe(1)
    t += 500
    for (let i = 0; i < 10; i++) n += d.push(8, 0, (t += 16)).direction ? 1 : 0
    expect(n).toBe(2)
  })
  it('small jitter below the lock distance does nothing', () => {
    const d = createSwipeDetector()
    expect(d.push(2, 1, 0)).toEqual({ direction: 0, consumed: false })
  })
})
