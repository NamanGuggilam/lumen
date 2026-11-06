import { describe, expect, it } from 'vitest'
import { frecencyScore, visitWeight } from '../../src/shared/frecency'

const DAY = 86_400_000
const now = 1_000 * DAY

describe('visitWeight', () => {
  it('uses the bucket boundaries', () => {
    expect(visitWeight(0)).toBe(100)
    expect(visitWeight(4 * DAY)).toBe(100)
    expect(visitWeight(4 * DAY + 1)).toBe(70)
    expect(visitWeight(14 * DAY)).toBe(70)
    expect(visitWeight(31 * DAY)).toBe(50)
    expect(visitWeight(90 * DAY)).toBe(30)
    expect(visitWeight(91 * DAY)).toBe(10)
  })
  it('treats future visits as age 0', () => {
    expect(visitWeight(-DAY)).toBe(100)
  })
})

describe('frecencyScore', () => {
  it('is 0 with no visits', () => {
    expect(frecencyScore([], now)).toBe(0)
  })
  it('doubles typed visits', () => {
    const a = frecencyScore([{ at: now, typed: false }], now)
    const b = frecencyScore([{ at: now, typed: true }], now)
    expect(a).toBe(100)
    expect(b).toBe(200)
  })
  it('sums buckets over the visits', () => {
    const v = [
      { at: now, typed: false },
      { at: now - 10 * DAY, typed: false },
      { at: now - 200 * DAY, typed: false },
    ]
    // (100 + 70 + 10) * 3/3
    expect(frecencyScore(v, now)).toBe(180)
  })
  it('samples only the 10 most recent visits and scales by total count', () => {
    const recent = Array.from({ length: 10 }, (_, i) => ({ at: now - i * 1000, typed: false }))
    const old = Array.from({ length: 10 }, () => ({ at: now - 365 * DAY, typed: false }))
    // sample sum = 1000, sample=10, total=20 -> 2000
    expect(frecencyScore([...old, ...recent], now)).toBe(2000)
  })
  it('honours an explicit total visit count', () => {
    expect(frecencyScore([{ at: now, typed: false }], now, 5)).toBe(500)
  })
  it('ranks frequent+recent above rare+old', () => {
    const hot = frecencyScore(Array.from({ length: 5 }, () => ({ at: now, typed: false })), now)
    const cold = frecencyScore([{ at: now - 100 * DAY, typed: false }], now)
    expect(hot).toBeGreaterThan(cold)
  })
})
