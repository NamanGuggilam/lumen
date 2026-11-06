import type { Settings } from './settings'

/** Base durations (ms) before the user's speed multiplier. Mirror --dur-open / --dur-close in tokens.css. */
export const MOTION = { openMs: 240, closeMs: 200 } as const

/** settings.appearance.motionScale × (developer slow motion ? 10 : 1). */
export function motionScale(s: Settings): number {
  return s.appearance.motionScale * (s.developer.slowMotion ? 10 : 1)
}

export function openMs(s: Settings): number {
  return Math.round(MOTION.openMs * motionScale(s))
}

export function closeMs(s: Settings): number {
  return Math.round(MOTION.closeMs * motionScale(s))
}

/** Reduced motion: 'on' / 'off' explicit, 'system' follows the OS flag passed in. */
export function reducedMotion(s: Settings, systemPrefersReduced: boolean): boolean {
  return s.appearance.reduceMotion === 'on' || (s.appearance.reduceMotion === 'system' && systemPrefersReduced)
}
