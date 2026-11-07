import { describe, expect, it } from 'vitest'
import { POPUP_GAP, POPUP_MARGIN, clampPopupSize, popupRect } from '../../../src/main/extensions/popupGeometry'

const win = { width: 1200, height: 800 }
const anchor = { x: 100, y: 20, width: 24, height: 24 }

describe('popup geometry', () => {
  it('clamps to 120x60 .. 800x600', () => {
    expect(clampPopupSize({ width: 10, height: 10 })).toEqual({ width: 120, height: 60 })
    expect(clampPopupSize({ width: 5000, height: 5000 })).toEqual({ width: 800, height: 600 })
    expect(clampPopupSize({ width: NaN, height: 200 })).toEqual({ width: 120, height: 200 })
  })
  it('sits under the anchor, left aligned', () => {
    expect(popupRect(anchor, { width: 300, height: 200 }, win)).toEqual({ x: 100, y: 20 + 24 + POPUP_GAP, width: 300, height: 200 })
  })
  it('stays inside the window horizontally', () => {
    const r = popupRect({ ...anchor, x: 1190 }, { width: 300, height: 200 }, win)
    expect(r.x + r.width).toBe(win.width - POPUP_MARGIN)
    expect(popupRect({ ...anchor, x: -50 }, { width: 300, height: 200 }, win).x).toBe(POPUP_MARGIN)
  })
  it('flips above when there is no room below', () => {
    const r = popupRect({ x: 100, y: 700, width: 24, height: 24 }, { width: 300, height: 400 }, win)
    expect(r.y + r.height).toBe(700 - POPUP_GAP)
  })
  it('shrinks to fit when neither side has room', () => {
    const r = popupRect(anchor, { width: 300, height: 600 }, { width: 400, height: 300 })
    expect(r.y + r.height).toBeLessThanOrEqual(300 - POPUP_MARGIN)
  })
})
