/** Pure two-finger horizontal swipe detector for `wheel` events. */
export interface SwipeOptions {
  /** Accumulated |deltaX| needed to fire. */
  threshold: number
  /** Total movement before the gesture axis is decided. */
  lockDistance: number
  /** Horizontal must exceed vertical by this factor to lock horizontal. */
  lockRatio: number
  /** Gap (ms) with no events that ends a gesture (momentum keeps events flowing). */
  idleMs: number
}

export const DEFAULT_SWIPE: SwipeOptions = { threshold: 80, lockDistance: 12, lockRatio: 1.5, idleMs: 180 }

export interface SwipeResult {
  /** +1 = next (fingers moved left, deltaX > 0), -1 = previous, 0 = none. */
  direction: 1 | -1 | 0
  /** Gesture is locked horizontal: caller should preventDefault. */
  consumed: boolean
}

export function createSwipeDetector(opts: Partial<SwipeOptions> = {}) {
  const o = { ...DEFAULT_SWIPE, ...opts }
  let ax = 0
  let ay = 0
  let lock: 'none' | 'h' | 'v' = 'none'
  let fired = false
  let last = -Infinity
  const reset = () => {
    ax = 0
    ay = 0
    lock = 'none'
    fired = false
  }
  return {
    reset,
    push(dx: number, dy: number, t: number): SwipeResult {
      if (t - last > o.idleMs) reset()
      last = t
      if (lock === 'v') return { direction: 0, consumed: false }
      ax += dx
      ay += dy
      if (lock === 'none') {
        if (Math.abs(ax) + Math.abs(ay) < o.lockDistance) return { direction: 0, consumed: false }
        lock = Math.abs(ax) >= o.lockRatio * Math.abs(ay) ? 'h' : 'v'
        if (lock === 'v') return { direction: 0, consumed: false }
      }
      if (fired || Math.abs(ax) < o.threshold) return { direction: 0, consumed: true }
      fired = true
      return { direction: ax > 0 ? 1 : -1, consumed: true }
    },
  }
}
