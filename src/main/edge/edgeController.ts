import type { EdgeMode, EdgeSide, EdgeSideState, EdgeView } from '../../shared/model'
import { DEFAULT_EDGE_TIMING, EdgeMachine, type EdgeTiming, type Point, type Size } from './edgeMachine'

export interface EdgeEnv {
  now(): number
  /** Cursor relative to the window content, or null when it is outside the window. */
  cursor(): Point | null
  contentSize(): Size
  windowFocused(): boolean
}

export interface EdgeControllerOptions {
  env: EdgeEnv
  initial?: Partial<Record<EdgeSide, Partial<EdgeSideState>>>
  /** Read on every tick, so settings changes apply live. Per side (the hot zone covers that side's gutter). */
  timing?: (side: EdgeSide) => EdgeTiming
  /** Read on every tick: depth of the Space rail beside a side's column (0 for sides without one). */
  lead?: (side: EdgeSide) => number
  /**
   * Fallback poll interval (ms). Pointer events (`pointer()`) are the trigger; the poll only reads
   * `env.cursor()` when no event arrived for `staleAfterMs` (cursor left the window, app switch).
   */
  fallbackIntervalMs?: number
  staleAfterMs?: number
  /** Opt-in diagnostics: every pointer sample, hold, hover report and view change, with the machine's state. */
  trace?: (entry: Record<string, unknown>) => void
}

/** Velocity window for flick detection. */
const VELOCITY_WINDOW_MS = 40
const MIN_VELOCITY_DT_MS = 4

const SIDES: EdgeSide[] = ['left', 'right']

export class EdgeController {
  private machines: Record<EdgeSide, EdgeMachine>
  private holds: Record<EdgeSide, Map<string, number>> = { left: new Map(), right: new Map() }
  private last: Record<EdgeSide, string> = { left: '', right: '' }
  private changeCbs = new Set<(side: EdgeSide, view: EdgeView) => void>()
  private primeCbs = new Set<(side: EdgeSide, primed: boolean) => void>()
  private lastPrimed: Record<EdgeSide, boolean> = { left: false, right: false }
  private persistCbs = new Set<(side: EdgeSide, state: EdgeSideState) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private deadlineTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private readonly env: EdgeEnv
  private readonly fallbackMs: number
  private readonly staleMs: number
  /** Latest pointer from events (window content coords; null = left the window) and when it came. */
  private eventCursor: Point | null = null
  private lastEventAt = -Infinity
  private samples: { t: number; x: number; y: number }[] = []
  private readonly trace?: (entry: Record<string, unknown>) => void
  private traceTicks = 0

  constructor(opts: EdgeControllerOptions) {
    this.env = opts.env
    this.trace = opts.trace
    this.fallbackMs = opts.fallbackIntervalMs ?? 100
    this.staleMs = opts.staleAfterMs ?? 300
    const timing = opts.timing ?? (() => DEFAULT_EDGE_TIMING)
    const mk = (side: EdgeSide) =>
      new EdgeMachine(
        side,
        { mode: opts.initial?.[side]?.mode ?? 'auto', width: opts.initial?.[side]?.width ?? (side === 'left' ? 248 : 360) },
        () => timing(side),
        () => opts.lead?.(side) ?? 0,
      )
    this.machines = { left: mk('left'), right: mk('right') }
    for (const s of SIDES) this.last[s] = JSON.stringify(this.machines[s].view())
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────
  /** Start the fallback poll. Safe to call twice. */
  start(): void {
    if (this.timer || this.disposed) return
    this.schedule()
  }
  private schedule(): void {
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.disposed) return
      if (this.env.now() - this.lastEventAt >= this.staleMs) this.tick()
      // Trace: while a side is shown floating, its full state once a second (to catch "won't close").
      if (this.trace && ++this.traceTicks % Math.max(1, Math.round(1000 / this.fallbackMs)) === 0)
        for (const s of SIDES) if (this.machines[s].view().floating) this.trace({ ev: 'state', side: s, state: this.machines[s].debug(), holds: Object.fromEntries(this.holds[s]) })
      this.schedule()
    }, this.fallbackMs)
  }
  dispose(): void {
    this.disposed = true
    if (this.timer) clearTimeout(this.timer)
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer)
    this.timer = this.deadlineTimer = null
    this.changeCbs.clear()
    this.primeCbs.clear()
    this.persistCbs.clear()
  }

  /**
   * A pointer event from any view in the window (window content coordinates; null = left the window).
   * Advances the machines immediately (no poll in the path) and arms an exact timer for any pending
   * reveal/hide deadline.
   */
  pointer(p: Point | null, opts: { leaving?: Point } = {}): void {
    if (this.disposed) return
    const now = this.env.now()
    this.trace?.({ ev: 'ptr', p, leaving: opts.leaving })
    this.lastEventAt = now
    // Left every view: read the real cursor now (it may sit just past the window's edge, which counts as the edge)
    // instead of waiting for the stale-event poll.
    this.eventCursor = p ?? this.env.cursor()
    // A leave keeps its position as a velocity sample: crossing from one view into another
    // (page → chrome gutter at the edge) must not reset a flick in progress.
    const sample = p ?? opts.leaving
    if (sample) {
      this.samples.push({ t: now, x: sample.x, y: sample.y })
      while (this.samples.length > 1 && now - this.samples[0]!.t > VELOCITY_WINDOW_MS) this.samples.shift()
    } else this.samples = []
    const first = this.samples[0]
    // The velocity includes a leave's position: flying out of the window toward an edge is still "toward" it.
    const dt = first && sample ? now - first.t : 0
    const vx = dt >= MIN_VELOCITY_DT_MS ? (sample!.x - first!.x) / dt : 0
    const vy = dt >= MIN_VELOCITY_DT_MS ? (sample!.y - first!.y) / dt : 0
    this.machines.left.setApproachSpeed(-vx, vy)
    this.machines.right.setApproachSpeed(vx, vy)
    if (!p && opts.leaving) for (const s of SIDES) this.machines[s].noteLeaving(opts.leaving)
    this.tick()
  }

  /** Advance both machines with the current cursor. Public so tests/integrator can force a step. */
  tick(): void {
    const now = this.env.now()
    // No pointer event for a velocity window: the cursor is resting (a timer tick), not moving.
    if (now - this.lastEventAt > VELOCITY_WINDOW_MS) for (const s of SIDES) this.machines[s].setApproachSpeed(0, 0)
    this.syncEnv()
    for (const s of SIDES) {
      const m = this.machines[s]
      m.setHoldCount(this.holdCount(s))
      m.tick(now)
    }
    this.emit()
    this.armDeadline(now)
  }

  /** One timer for the soonest pending transition (reveal dwell or hide linger). */
  private armDeadline(now: number): void {
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer)
    this.deadlineTimer = null
    let due: number | null = null
    for (const s of SIDES) {
      const d = this.machines[s].nextDeadline()
      if (d !== null && (due === null || d < due)) due = d
    }
    if (due === null || this.disposed) return
    this.deadlineTimer = setTimeout(() => {
      this.deadlineTimer = null
      if (!this.disposed) this.tick()
    }, Math.max(0, due - now))
  }

  // ── commands ──────────────────────────────────────────────────────────────
  /** A complete press-and-release: cycles auto-hidden → peek → pinned → auto-hidden. */
  toggle(side: EdgeSide): void {
    this.keyDown(side, false)
    this.keyUp(side)
  }
  /** Call from before-input-event on keyDown (repeat = input.isAutoRepeat). */
  keyDown(side: EdgeSide, repeat: boolean): void {
    this.syncEnv()
    if (this.machines[side].keyDown(repeat)) this.firePersist(side)
    this.emit()
  }
  /** Call from before-input-event on keyUp of the shortcut's main key. */
  keyUp(side: EdgeSide): void {
    this.syncEnv()
    this.machines[side].keyUp()
    this.emit()
  }
  /** Reference-counted by reason. Releasing the last hold starts the hide timer. */
  hold(side: EdgeSide, reason: string, on: boolean): void {
    this.trace?.({ ev: 'hold', side, reason, on })
    const map = this.holds[side]
    const n = map.get(reason) ?? 0
    if (on) map.set(reason, n + 1)
    else if (n <= 1) map.delete(reason)
    else map.set(reason, n - 1)
    this.machines[side].setHoldCount(this.holdCount(side))
    this.tick() // releasing the last hold starts the hide linger now
  }
  private holdCount(side: EdgeSide): number {
    let t = 0
    for (const n of this.holds[side].values()) t += n
    return t
  }
  /** The floating view is no longer on screen: drop the reveal and any holds its (hidden) renderer still owns. */
  dismiss(side: EdgeSide, reason: string): void {
    this.trace?.({ ev: 'dismiss', side, reason })
    this.holds[side].clear()
    this.machines[side].setHoldCount(0)
    this.machines[side].dismiss()
    this.emit()
  }
  endPeek(side: EdgeSide): void {
    this.machines[side].endPeek()
    this.tick()
  }
  pointerInside(side: EdgeSide, inside: boolean): void {
    this.trace?.({ ev: 'inside', side, inside })
    this.machines[side].setPointerInside(inside)
    this.tick()
  }
  setWidth(side: EdgeSide, w: number): void {
    if (this.machines[side].setWidth(w)) {
      this.firePersist(side)
      this.emit()
    }
  }
  setMode(side: EdgeSide, mode: EdgeMode): void {
    if (this.machines[side].setMode(mode)) {
      this.firePersist(side)
      this.emit()
    }
  }
  /** Focus mode: both sides behave as auto+hidden; edge reveal still works. */
  forceHidden(on: boolean): void {
    for (const s of SIDES) this.machines[s].setForceHidden(on)
    this.emit()
  }

  // ── output ────────────────────────────────────────────────────────────────
  view(side: EdgeSide): EdgeView {
    return this.machines[side].view()
  }
  onChange(cb: (side: EdgeSide, view: EdgeView) => void): () => void {
    this.changeCbs.add(cb)
    return () => this.changeCbs.delete(cb)
  }
  /** The cursor came near (or left) a hidden edge: pre-warm (or release) that side's views. */
  onPrime(cb: (side: EdgeSide, primed: boolean) => void): () => void {
    this.primeCbs.add(cb)
    return () => this.primeCbs.delete(cb)
  }
  primed(side: EdgeSide): boolean {
    return this.lastPrimed[side]
  }

  /** Fires only when mode or width changed (not on reveal/hide). */
  onPersist(cb: (side: EdgeSide, state: EdgeSideState) => void): () => void {
    this.persistCbs.add(cb)
    return () => this.persistCbs.delete(cb)
  }

  /** Event cursor while events are fresh; otherwise ask the environment (real OS cursor). */
  private currentCursor(): Point | null {
    return this.env.now() - this.lastEventAt < this.staleMs ? this.eventCursor : this.env.cursor()
  }

  private syncEnv(): void {
    const cursor = this.currentCursor()
    if (this.trace && this.env.now() - this.lastEventAt >= this.staleMs) this.trace({ ev: 'poll', cursor })
    const size = this.env.contentSize()
    const focused = this.env.windowFocused()
    for (const s of SIDES) {
      const m = this.machines[s]
      m.setCursor(cursor)
      m.setWindowSize(size)
      m.setFocused(focused)
    }
  }
  private firePersist(side: EdgeSide): void {
    const { mode, width } = this.machines[side]
    for (const cb of this.persistCbs) cb(side, { mode, width })
  }
  private emit(): void {
    this.emitViews()
    // After view changes: a reveal un-primes its side, and the reveal must already own the views.
    for (const s of SIDES) {
      const p = this.machines[s].primed()
      if (p !== this.lastPrimed[s]) {
        this.lastPrimed[s] = p
        for (const cb of this.primeCbs) cb(s, p)
      }
    }
  }
  private emitViews(): void {
    for (const s of SIDES) {
      const key = JSON.stringify(this.machines[s].view())
      if (key === this.last[s]) continue
      this.last[s] = key
      this.trace?.({ ev: 'view', side: s, view: this.machines[s].view(), state: this.machines[s].debug(), holds: Object.fromEntries(this.holds[s]) })
      for (const cb of this.changeCbs) cb(s, this.machines[s].view())
    }
  }
}
