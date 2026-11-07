/**
 * Two-finger horizontal swipe between Spaces: a pure gesture model fed with `wheel` deltas.
 *
 * Chromium exposes no wheel phases to JS, so the end of the fingers is derived from timing and deltas: macOS
 * follows a release with momentum events whose deltas decay smoothly, and with no momentum (fingers rest, then lift)
 * the events simply stop. Both count as "released"; momentum after that is ignored.
 *
 * Units: `pos` is the offset in Spaces (1 = one full column width). Positive = toward the NEXT Space (fingers
 * moved left, wheel deltaX > 0). Velocity is px/ms in the same direction.
 */
export const SPACE_SWIPE = {
  /** Total movement (px) before the gesture axis is decided. */
  lockDistance: 10,
  /** Content moves this many px per px of finger travel (under 1:1: deliberate friction, moving Spaces takes intent). */
  gain: 0.7,
  /** Released past this fraction of the column, it lands on the neighbour (otherwise springs back). */
  snapDistance: 0.55,
  /** |dx| must exceed |dy| by this factor to lock horizontal. */
  lockRatio: 1.2,
  /** Gap (ms) with no wheel events that ends a gesture. */
  idleMs: 100,
  /** Consecutive smoothly shrinking same-direction deltas that mean "fingers lifted, momentum started". */
  momentumRun: 4,
  /** A momentum step shrinks by a factor within [momentumMinRatio, momentumMaxRatio]. */
  momentumMinRatio: 0.4,
  momentumMaxRatio: 0.995,
  /** Deltas smaller than this (px) never count toward momentum detection. */
  momentumMinDelta: 1,
  /**
   * Real macOS momentum repeats integer deltas (5, 4, 4, 3, 3, 2, 2…), which a strictly-shrinking test misses (the
   * gesture then waited for the whole momentum tail, ~1s). A run of non-increasing deltas also counts once it has
   * decayed to at most this fraction of the run's peak.
   */
  momentumDecay: 0.75,
  /** After release, a delta this many times the previous one (and at least reengageMin px) is a new touch. */
  reengageRatio: 2.5,
  reengageMin: 8,
  /**
   * Momentum only decays: after release, this many consecutive rising deltas (each at least reengageRiseMin px), or
   * any reversal of direction, means the fingers are down again: a new swipe starts at once (no waiting out the tail).
   */
  reengageRises: 3,
  reengageRiseMin: 2,
  /** Each rising step must grow by at least this factor (macOS momentum wobbles a little; a new touch clearly grows). */
  reengageRiseRatio: 1.25,
  /**
   * Optional time lock after a release (0 = none). The momentum/new-touch distinction is by shape alone (momentum
   * only decays; a new touch rises 3× in a row by ≥1.25×, or reverses), so an immediate second swipe is never ignored.
   */
  reengageCooldownMs: 0,
  /**
   * After a release, a new swipe can only start once a delta at most this small (px) has been seen: a new touch always
   * begins slowly (the fingers lift and land again), while one long drag, even with events merged when the app is
   * busy, never dips that low, so a single gesture can never switch twice.
   */
  reengageLowPx: 3,
  /** Release velocity (px/ms) from which a short flick advances regardless of distance. */
  flingVelocity: 0.55,
  /** A flick must have moved at least this far (px) to count. */
  flingMinDistance: 32,
  /** Window (ms) over which release velocity is measured. */
  velocityWindowMs: 100,
  /** Assumed duration (ms) one wheel event stands for when measuring velocity. */
  frameMs: 16,
  /** Rubber band at the first/last Space: max stretch (fraction of the column width) and stiffness. */
  edgeMaxStretch: 0.22,
  edgeStiffness: 0.55,
} as const

export type SpaceSwipeOptions = { -readonly [K in keyof typeof SPACE_SWIPE]: number }

export interface SwipeCtx {
  hasPrev: boolean
  hasNext: boolean
  /** Column width in px (deltas are 1:1 with pixels). */
  width: number
}

export interface SwipeRelease {
  /** -1 = previous Space, 0 = stay, +1 = next. */
  target: -1 | 0 | 1
  /** Rendered offset (Spaces) at release: where the snap animation starts. */
  from: number
  /** px/ms toward next. */
  velocity: number
}

export interface SwipeUpdate {
  /** The event belongs to the gesture: the caller should preventDefault it. */
  consume: boolean
  /** The horizontal lock was just decided: mount the neighbours. */
  started?: boolean
  /** Rendered offset in Spaces (rubber-banded at the ends) to apply now. */
  pos?: number
  release?: SwipeRelease
}

/** iOS-style resistance: grows from 0 and approaches `max`. `x` and the result are in Spaces. */
export function rubberBand(x: number, max: number, stiffness: number): number {
  if (x <= 0) return 0
  return (1 - 1 / ((x * stiffness) / max + 1)) * max
}

/** Raw (finger) offset in Spaces to the rendered offset: clamped to one Space, rubber-banded past the ends. */
export function renderPos(
  raw: number,
  ctx: Pick<SwipeCtx, 'hasPrev' | 'hasNext'>,
  o: Pick<SpaceSwipeOptions, 'edgeMaxStretch' | 'edgeStiffness'> = SPACE_SWIPE,
): number {
  if (raw > 0) return ctx.hasNext ? Math.min(raw, 1) : rubberBand(raw, o.edgeMaxStretch, o.edgeStiffness)
  if (raw < 0) return ctx.hasPrev ? Math.max(raw, -1) : -rubberBand(-raw, o.edgeMaxStretch, o.edgeStiffness)
  return 0
}

/** Where a release lands: whichever Space is mostly showing, or the flick direction for a fast short flick. */
export function snapTarget(
  pos: number,
  velocity: number,
  width: number,
  ctx: Pick<SwipeCtx, 'hasPrev' | 'hasNext'>,
  o: Pick<SpaceSwipeOptions, 'flingVelocity' | 'flingMinDistance' | 'snapDistance'> = SPACE_SWIPE,
): -1 | 0 | 1 {
  let t: -1 | 0 | 1 = pos >= o.snapDistance ? 1 : pos <= -o.snapDistance ? -1 : 0
  if (Math.abs(velocity) >= o.flingVelocity) {
    const dir = velocity > 0 ? 1 : -1
    // A flick against the current offset cancels; one with it (and some travel) advances.
    if (pos !== 0 && Math.sign(pos) !== dir) t = 0
    else if (Math.abs(pos) * width >= o.flingMinDistance) t = dir
  }
  if (t === 1 && !ctx.hasNext) return 0
  if (t === -1 && !ctx.hasPrev) return 0
  return t
}

type Phase = 'idle' | 'undecided' | 'tracking' | 'released' | 'ignored'

export function createSpaceSwipe(opts: Partial<SpaceSwipeOptions> = {}) {
  const o: SpaceSwipeOptions = { ...SPACE_SWIPE, ...opts }
  let phase: Phase = 'idle'
  let ax = 0
  let ay = 0
  let lastT = -Infinity
  let prevDx = 0
  let run = 0
  let runPeak = 0
  let looseRun = 0
  /** Consecutive rising deltas after a release (a new touch; momentum never rises). */
  let rises = 0
  /** When the current gesture was released (for the re-engage cooldown). */
  let releasedAt = -Infinity
  /** Since the last release, the deltas have dipped to near zero (a lift/new touch boundary). */
  let sawLow = false
  let samples: { t: number; dx: number }[] = []
  let lastCtx: SwipeCtx = { hasPrev: false, hasNext: false, width: 1 }

  const reset = () => {
    phase = 'idle'
    ax = 0
    ay = 0
    prevDx = 0
    run = 0
    looseRun = 0
    runPeak = 0
    rises = 0
    samples = []
  }

  const velocity = (): number => {
    const last = samples[samples.length - 1]
    if (!last) return 0
    const win = samples.filter((s) => s.t >= last.t - o.velocityWindowMs)
    const span = last.t - win[0]!.t + o.frameMs
    return (win.reduce((a, s) => a + s.dx, 0) * o.gain) / span // content velocity (finger velocity × gain)
  }

  /** `rested`: the events just stopped (fingers rested, then lifted): no fling, the position alone decides. */
  const release = (ctx: SwipeCtx, rested = false): SwipeUpdate => {
    const raw = (ax * o.gain) / ctx.width
    const from = renderPos(raw, ctx, o)
    const v = rested ? 0 : velocity()
    const target = snapTarget(Math.max(-1, Math.min(1, raw)), v, ctx.width, ctx, o)
    phase = 'released'
    releasedAt = lastT
    rises = 0
    sawLow = false
    return { consume: true, pos: from, release: { target, from, velocity: v } }
  }

  return {
    get phase(): Phase {
      return phase
    },
    reset,
    /** Feed one wheel event (deltas in px, `t` = event timestamp in ms). */
    push(dx: number, dy: number, t: number, ctx: SwipeCtx): SwipeUpdate {
      lastCtx = ctx
      if (t - lastT > o.idleMs) reset()
      lastT = t
      if (phase === 'ignored') return { consume: false }
      if (phase === 'released') {
        // Momentum tail: swallowed. A sudden big delta is a new touch.
        const a = Math.abs(dx)
        const p = Math.abs(prevDx)
        const horizontal = a > Math.abs(dy)
        const reversed = horizontal && a >= 1 && p > 0 && Math.sign(dx) !== Math.sign(prevDx)
        rises = horizontal && a >= o.reengageRiseMin && a >= p * o.reengageRiseRatio ? rises + 1 : 0
        const cooled = t - releasedAt >= o.reengageCooldownMs
        if (a <= o.reengageLowPx) sawLow = true
        const fresh = sawLow && cooled
        if (fresh && (reversed || rises >= o.reengageRises || (a >= o.reengageMin && a > p * o.reengageRatio && horizontal))) reset()
        else {
          prevDx = dx
          return { consume: true }
        }
      }
      let started = false
      ax += dx
      ay += dy
      if (phase === 'idle') phase = 'undecided'
      samples.push({ t, dx })
      if (samples.length > 64) samples.shift()
      if (phase === 'undecided') {
        if (Math.abs(ax) + Math.abs(ay) < o.lockDistance) {
          prevDx = dx
          return { consume: false }
        }
        if (Math.abs(ax) < o.lockRatio * Math.abs(ay) || (!ctx.hasPrev && !ctx.hasNext)) {
          phase = 'ignored'
          return { consume: false }
        }
        phase = 'tracking'
        started = true
      }
      // Momentum signature: same-direction deltas shrinking smoothly.
      const a = Math.abs(dx)
      const p = Math.abs(prevDx)
      // Strict: every step shrinks smoothly. Loose: non-increasing steps (repeats allowed) that have clearly decayed.
      const sameDir = p > 0 && Math.sign(dx) === Math.sign(prevDx)
      if (a >= o.momentumMinDelta && sameDir && a >= p * o.momentumMinRatio && a <= p * o.momentumMaxRatio) run++
      else run = 0
      if (a >= o.momentumMinDelta && sameDir && a <= p) {
        if (looseRun === 0) runPeak = p
        looseRun++
      } else looseRun = 0
      prevDx = dx
      if (run >= o.momentumRun || (looseRun >= o.momentumRun && a <= runPeak * o.momentumDecay)) return { ...release(ctx), started }
      return { consume: true, started, pos: renderPos((ax * o.gain) / ctx.width, ctx, o) }
    },
    /** The event stream went quiet: release a gesture that is still tracking. */
    flush(): SwipeUpdate | null {
      if (phase !== 'tracking') {
        if (phase !== 'released') reset()
        return null
      }
      return release(lastCtx, true)
    },
  }
}
