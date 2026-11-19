import { describe, expect, it } from 'vitest'
import { EDGE_OVERSHOOT_PX, edgeCursor } from '../../src/shared/layout'

describe('edgeCursor', () => {
  it('passes through points inside the window', () => {
    expect(edgeCursor(100, 50, 1442, 780)).toEqual({ x: 100, y: 50 })
  })
  it('snaps a small overshoot onto the edge', () => {
    expect(edgeCursor(1442 + EDGE_OVERSHOOT_PX, 50, 1442, 780)).toEqual({ x: 1442, y: 50 })
    expect(edgeCursor(-EDGE_OVERSHOOT_PX, 50, 1442, 780)).toEqual({ x: 0, y: 50 })
  })
  it('counts the whole narrow gap to the screen edge (window 28px short of the right screen edge)', () => {
    expect(edgeCursor(1469 - 0, 300, 1442, 780, 0, 28)).toEqual({ x: 1442, y: 300 })
    expect(edgeCursor(1442 + 27, 300, 1442, 780, 0, 0)).toBeNull()
    expect(edgeCursor(-40, 300, 1442, 780, 40, 0)).toEqual({ x: 0, y: 300 })
  })
  it('ignores the desktop far from a window in the middle of the screen', () => {
    expect(edgeCursor(1442 + 100, 300, 1442, 780, 0, 400)).toBeNull()
    expect(edgeCursor(1442 + 25, 300, 1442, 780, 0, 400)).toBeNull()
  })
  it('ignores points above or below the window', () => {
    expect(edgeCursor(1450, -5, 1442, 780, 0, 28)).toBeNull()
    expect(edgeCursor(1450, 790, 1442, 780, 0, 28)).toBeNull()
  })
})
