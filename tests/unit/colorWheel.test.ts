import { describe, expect, it } from 'vitest'
import { hexToHsl, hslToHex, offsetOf, pointFromOffset, wheelColor, wheelPointOf, WHEEL_LIGHTNESS } from '../../src/shared/colorWheel'

describe('hsl and hex', () => {
  it('converts the primaries both ways', () => {
    expect(hslToHex(0, 1, 0.5)).toBe('#ff0000')
    expect(hslToHex(120, 1, 0.5)).toBe('#00ff00')
    expect(hslToHex(240, 1, 0.5)).toBe('#0000ff')
    expect(hslToHex(-120, 1, 0.5)).toBe('#0000ff') // wraps
    expect(hslToHex(0, 0, 0.5)).toBe('#808080')
    expect(hexToHsl('#ff0000')).toEqual({ h: 0, s: 1, l: 0.5 })
    expect(hexToHsl('#808080')).toMatchObject({ h: 0, s: 0 })
    expect(hexToHsl('red')).toBeNull()
  })
  it('round-trips a palette colour to within a step', () => {
    const c = hexToHsl('#6b7f99')!
    expect(hslToHex(c.h, c.s, c.l)).toBe('#6b7f99')
  })
})

describe('the wheel', () => {
  it('up is red, right is a quarter turn on, the centre is grey, and outside the rim clamps', () => {
    expect(pointFromOffset(0, -1)).toEqual({ hue: 0, saturation: 1 })
    expect(pointFromOffset(1, 0).hue).toBeCloseTo(90)
    expect(pointFromOffset(0, 0.5)).toMatchObject({ hue: 180, saturation: 0.5 })
    expect(pointFromOffset(0, 0).saturation).toBe(0)
    expect(pointFromOffset(3, 0).saturation).toBe(1)
  })
  it('the knob sits where the colour is, and picking there gives the colour back', () => {
    const p = { hue: 210, saturation: 0.6 }
    const o = offsetOf(p)
    const back = pointFromOffset(o.dx, o.dy)
    expect(back.hue).toBeCloseTo(210)
    expect(back.saturation).toBeCloseTo(0.6)
    const hex = wheelColor(p)
    expect(hexToHsl(hex)!.l).toBeCloseTo(WHEEL_LIGHTNESS, 1)
    expect(wheelPointOf(hex).hue).toBeCloseTo(210, 0)
    expect(wheelPointOf('nope')).toEqual({ hue: 0, saturation: 0 })
  })
})
