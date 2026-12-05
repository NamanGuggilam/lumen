/**
 * Colour wheel maths (the Space editor's wheel, like Arc's theme picker). Pure.
 *
 * The wheel is hue by angle and saturation by distance from the centre, at one fixed lightness, so every pick is a
 * usable background tint (never near-black or near-white).
 */
export const WHEEL_LIGHTNESS = 0.58

export interface WheelPoint {
  /** Degrees, 0 = red at the top, clockwise. */
  hue: number
  /** 0 (centre, grey) … 1 (rim, vivid). */
  saturation: number
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const a = clamp01(s) * Math.min(clamp01(l), 1 - clamp01(l))
  const f = (n: number) => {
    const k = (n + hue / 30) % 12
    const c = clamp01(l) - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!m) return null
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60
  return { h, s: clamp01(s), l }
}

/** The colour at a wheel point. */
export function wheelColor(p: WheelPoint): string {
  return hslToHex(p.hue, p.saturation, WHEEL_LIGHTNESS)
}

/** Where a colour sits on the wheel (its hue and saturation; lightness is the wheel's). */
export function wheelPointOf(hex: string): WheelPoint {
  const c = hexToHsl(hex)
  return c ? { hue: c.h, saturation: c.s } : { hue: 0, saturation: 0 }
}

/** A pointer position relative to the wheel's centre (x right, y down), in units of its radius → a wheel point. */
export function pointFromOffset(dx: number, dy: number): WheelPoint {
  const hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
  return { hue, saturation: clamp01(Math.hypot(dx, dy)) }
}

/** The knob's offset from the centre for a wheel point, in units of the radius. */
export function offsetOf(p: WheelPoint): { dx: number; dy: number } {
  const a = (p.hue * Math.PI) / 180
  return { dx: Math.sin(a) * p.saturation, dy: -Math.cos(a) * p.saturation }
}
