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
  /** Read on every tick, so settings changes apply live. */
  timing?: () => EdgeTiming
  /** Poll intervals in ms (active = something may change; idle otherwise). */
  activeIntervalMs?: number
  idleIntervalMs?: number
}

const SIDES: EdgeSide[] = ['left', 'right']

export class EdgeController {
  private machines: Record<EdgeSide, EdgeMachine>
  private holds: Record<EdgeSide, Map<string, number>> = { left: new Map(), right: new Map() }
  private last: Record<EdgeSide, string> = { left: '', right: '' }
  private changeCbs = new Set<(side: EdgeSide, view: EdgeView) => void>()
  private persistCbs = new Set<(side: EdgeSide, state: EdgeSideState) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private readonly env: EdgeEnv
  private readonly activeMs: number
  private readonly idleMs: number

  constructor(opts: EdgeControllerOptions) {
    this.env = opts.env
    this.activeMs = opts.activeIntervalMs ?? 16
    this.idleMs = opts.idleIntervalMs ?? 50
    const timing = opts.timing ?? (() => DEFAULT_EDGE_TIMING)
    const mk = (side: EdgeSide) =>
      new EdgeMachine(
        side,
        { mode: opts.initial?.[side]?.mode ?? 'auto', width: opts.initial?.[side]?.width ?? (side === 'left' ? 248 : 360) },
        timing,
      )
    this.machines = { left: mk('left'), right: mk('right') }
    for (const s of SIDES) this.last[s] = JSON.stringify(this.machines[s].view())
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────
  /** Begin polling (~16ms while something can change, ~50ms idle). Safe to call twice. */
  start(): void {
    if (this.timer || this.disposed) return
    this.schedule()
  }
  private schedule(): void {
    const active = SIDES.some((s) => this.machines[s].isActive())
    this.timer = setTimeout(
      () => {
        this.timer = null
        if (this.disposed) return
        this.tick()
        this.schedule()
      },
      active ? this.activeMs : this.idleMs,
    )
  }
  dispose(): void {
    this.disposed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.changeCbs.clear()
    this.persistCbs.clear()
  }

  /** Poll the env once and advance both machines. Public so tests/integrator can force a step. */
  tick(): void {
    const now = this.env.now()
    this.syncEnv()
    for (const s of SIDES) {
      const m = this.machines[s]
      m.setHoldCount(this.holdCount(s))
      m.tick(now)
    }
    this.emit()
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
    const map = this.holds[side]
    const n = map.get(reason) ?? 0
    if (on) map.set(reason, n + 1)
    else if (n <= 1) map.delete(reason)
    else map.set(reason, n - 1)
    this.machines[side].setHoldCount(this.holdCount(side))
  }
  private holdCount(side: EdgeSide): number {
    let t = 0
    for (const n of this.holds[side].values()) t += n
    return t
  }
  pointerInside(side: EdgeSide, inside: boolean): void {
    this.machines[side].setPointerInside(inside)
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
  /** Fires only when mode or width changed (not on reveal/hide). */
  onPersist(cb: (side: EdgeSide, state: EdgeSideState) => void): () => void {
    this.persistCbs.add(cb)
    return () => this.persistCbs.delete(cb)
  }

  private syncEnv(): void {
    const cursor = this.env.cursor()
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
    for (const s of SIDES) {
      const key = JSON.stringify(this.machines[s].view())
      if (key === this.last[s]) continue
      this.last[s] = key
      for (const cb of this.changeCbs) cb(s, this.machines[s].view())
    }
  }
}
