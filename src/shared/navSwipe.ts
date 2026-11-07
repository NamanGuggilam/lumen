/**
 * Two-finger swipe back/forward on a web page: the Space-swipe gesture model (`spaceSwipe.ts`) fed with the page's
 * `wheel` events by the media preload. Dependency-free on purpose (the sandboxed preload bundles it).
 *
 * A gesture belongs to the page, not to navigation, when the page can still scroll horizontally that way (or it
 * handled the wheel itself): then it is ignored until the fingers stop. Otherwise it reports progress (0..1 of the
 * commit distance) and, at release, whether to navigate. "Back" is fingers moving right (wheel deltaX < 0), like
 * Safari and Chrome.
 */
import { createSpaceSwipe, SPACE_SWIPE } from './spaceSwipe'

export const NAV_SWIPE_CHANNEL = 'lumen:nav-swipe'

export const NAV_SWIPE = {
  /** Finger travel (px) that counts as a full swipe; past `snapDistance` of it (or a fling) it navigates. */
  distancePx: 260,
  /** 1:1: the page follows the fingers. */
  gain: 1,
  snapDistance: 0.5,
  /** A fast flick also navigates, but only after real travel (an accidental back is worse than a missed one). */
  flingVelocity: 0.8,
  flingMinDistance: 90,
  /** Progress updates finer than this are not sent. */
  progressStep: 0.02,
  /** The page slides at most this far (px) with the fingers, uncovering the arrow. */
  maxShiftPx: 72,
  /** Slide back to place after release (ms). */
  settleMs: 140,
} as const

export type NavDir = 'back' | 'forward'
export type NavSwipeMsg = { kind: 'progress'; dir: NavDir; amount: number } | { kind: 'end'; dir: NavDir; commit: boolean }

export function createNavSwipe() {
  const model = createSpaceSwipe({
    gain: NAV_SWIPE.gain,
    snapDistance: NAV_SWIPE.snapDistance,
    flingVelocity: NAV_SWIPE.flingVelocity,
    flingMinDistance: NAV_SWIPE.flingMinDistance,
  })
  const ctx = { hasPrev: true, hasNext: true, width: NAV_SWIPE.distancePx }
  let lastT = -Infinity
  let pageOwns = false
  let tracking = false
  let sent: { dir: NavDir; amount: number } | null = null

  const dirOf = (pos: number): NavDir => (pos < 0 ? 'back' : 'forward')
  const end = (target: -1 | 0 | 1, from: number): NavSwipeMsg | null => {
    const was = tracking
    tracking = false
    sent = null
    if (!was) return null
    return { kind: 'end', dir: target !== 0 ? (target < 0 ? 'back' : 'forward') : dirOf(from), commit: target !== 0 }
  }

  return {
    /**
     * One wheel event. `pageCanScroll(dir)` answers whether the page would scroll horizontally that way at the
     * pointer (asked once, when the gesture locks horizontal).
     */
    push(dx: number, dy: number, t: number, pageCanScroll: (dir: NavDir) => boolean): NavSwipeMsg | null {
      if (t - lastT > SPACE_SWIPE.idleMs) pageOwns = false
      lastT = t
      if (pageOwns) return null
      const u = model.push(dx, dy, t, ctx)
      if (u.started) {
        if (pageCanScroll(dx < 0 ? 'back' : 'forward')) {
          pageOwns = true
          model.reset()
          return null
        }
        tracking = true
      }
      if (u.release) return end(u.release.target, u.release.from)
      if (!tracking || u.pos === undefined) return null
      const dir = dirOf(u.pos)
      const amount = Math.min(1, Math.abs(u.pos) / NAV_SWIPE.snapDistance)
      if (sent && sent.dir === dir && Math.abs(sent.amount - amount) < NAV_SWIPE.progressStep) return null
      sent = { dir, amount }
      return { kind: 'progress', dir, amount }
    },
    /** The wheel stream went quiet. */
    flush(): NavSwipeMsg | null {
      const u = model.flush()
      if (u?.release) return end(u.release.target, u.release.from)
      return null
    },
  }
}
