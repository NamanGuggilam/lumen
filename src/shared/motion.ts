import type { Settings } from './settings'

/**
 * Sidebar / right panel / Peek slides. Durations come from settings.edges.openMs / closeMs
 * (defaults 180 / 150) times the speed multiplier; the renderer mirrors them as --dur-open / --dur-close.
 */

/** settings.appearance.motionScale × (developer slow motion ? 10 : 1). */
export function motionScale(s: Settings): number {
  return s.appearance.motionScale * (s.developer.slowMotion ? 10 : 1)
}

export function openMs(s: Settings): number {
  return Math.round(s.edges.openMs * motionScale(s))
}

export function closeMs(s: Settings): number {
  return Math.round(s.edges.closeMs * motionScale(s))
}

/** Reduced motion: 'on' / 'off' explicit, 'system' follows the OS flag passed in. */
export function reducedMotion(s: Settings, systemPrefersReduced: boolean): boolean {
  return s.appearance.reduceMotion === 'on' || (s.appearance.reduceMotion === 'system' && systemPrefersReduced)
}
