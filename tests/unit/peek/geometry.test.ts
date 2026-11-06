import { describe, expect, it } from 'vitest'
import {
  controlBarRect,
  PEEK_BAR_GAP,
  PEEK_BAR_HEIGHT,
  PEEK_MAX_HEIGHT,
  PEEK_MAX_WIDTH,
  peekRect,
  scaleRect,
} from '../../../src/main/peek/geometry'

describe('peekRect', () => {
  it('is ~78% and centred for a typical window', () => {
    const c = { x: 260, y: 10, width: 1000, height: 700 }
    const r = peekRect(c)
    expect(r.width).toBe(780)
    expect(r.x + r.width / 2).toBe(c.x + c.width / 2)
    // The whole stack (bar + gap + card) is centred vertically.
    const top = r.y - PEEK_BAR_GAP - PEEK_BAR_HEIGHT
    const bottom = r.y + r.height
    expect(Math.abs(top - c.y - (c.y + c.height - bottom))).toBeLessThanOrEqual(1)
    expect(bottom - top).toBe(Math.round(700 * 0.78))
  })
  it('caps at max size', () => {
    const r = peekRect({ x: 0, y: 0, width: 3000, height: 2000 })
    expect(r.width).toBe(PEEK_MAX_WIDTH)
    expect(r.height).toBe(PEEK_MAX_HEIGHT)
  })
  it('stays inside the content rect', () => {
    const c = { x: 5, y: 7, width: 300, height: 200 }
    const r = peekRect(c)
    const bar = controlBarRect(r)
    expect(bar.y).toBeGreaterThanOrEqual(c.y)
    expect(r.x).toBeGreaterThanOrEqual(c.x)
    expect(r.x + r.width).toBeLessThanOrEqual(c.x + c.width)
    expect(r.y + r.height).toBeLessThanOrEqual(c.y + c.height)
  })
  it('never goes negative for tiny areas', () => {
    const r = peekRect({ x: 0, y: 0, width: 20, height: 20 })
    expect(r.width).toBeGreaterThanOrEqual(0)
    expect(r.height).toBe(0)
  })
})

describe('controlBarRect / scaleRect', () => {
  it('bar sits above the card at card width', () => {
    const card = { x: 100, y: 200, width: 500, height: 300 }
    const bar = controlBarRect(card)
    expect(bar).toEqual({ x: 100, y: 200 - PEEK_BAR_GAP - PEEK_BAR_HEIGHT, width: 500, height: PEEK_BAR_HEIGHT })
  })
  it('scales about the centre', () => {
    const s = scaleRect({ x: 0, y: 0, width: 100, height: 100 }, 0.9)
    expect(s).toEqual({ x: 5, y: 5, width: 90, height: 90 })
  })
})
