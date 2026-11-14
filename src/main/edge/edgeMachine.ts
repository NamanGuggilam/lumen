import type { EdgeMode, EdgeSide, EdgeView } from '../../shared/model'

/** Allowed widths per side (matches settings.sidebar.width / settings.rightPanel.width). */
export const EDGE_WIDTH_LIMITS: Record<EdgeSide, { min: number; max: number }> = {
  left: { min: 180, max: 480 },
  // Right: the real cap is 60% of the window (applied at layout, see clampToWindow).
  right: { min: 280, max: 2400 },
}

export interface EdgeTiming {
  /** Resting in the hot zone (or after sliding along the edge): wait this long before revealing. */
  revealDelayMs: number
  hideDelayMs: number
  hotZonePx: number
  /** Speed toward the edge (px/ms) that counts as "moving toward it": reveal with no delay. */
  flickPxPerMs: number
  /** A revealed sidebar stays while the pointer is within this many px past its card (forgiving exits). */
  leaveMarginPx?: number
  /**
   * Moving toward the edge reveals as soon as the pointer is this close (px), even before the hot strip, and when
   * it flies out of the window through that edge (a quick flick often crosses a thin strip between two events).
   */
  approachZonePx?: number
  /**
   * Speed toward the edge (px/ms) needed to reveal early from the approach zone (outside the hot strip). Slower drift
   * there is someone working near the page's edge, not reaching for the sidebar; it must reach the strip first.
   */
  approachFlickPxPerMs?: number
}

/** Fallback only (the app always passes settings.edges); kept minimal so unit tests read plainly. */
export const DEFAULT_EDGE_TIMING: EdgeTiming = { revealDelayMs: 100, hideDelayMs: 150, hotZonePx: 6, flickPxPerMs: 0.05, leaveMarginPx: 0 }

/** Below this speed along the edge (px/ms) the pointer is not "sliding" along it. */
export const SLIDE_MIN_PX_PER_MS = 0.05

/**
 * Within this distance of a hidden edge the window "primes" that side: the overlay / panel views are
 * made visible off-screen so the compositor is already producing frames when the reveal fires.
 * (A hidden view needs 1–2 frames to start painting; priming removes that from the reveal path.)
 */
export const PRIME_DISTANCE_PX = 160

export function clampEdgeWidth(side: EdgeSide, w: number): number {
  const { min, max } = EDGE_WIDTH_LIMITS[side]
  if (!Number.isFinite(w)) return min
  return Math.min(max, Math.max(min, Math.round(w)))
}

export interface Point {
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}

/**
 * State machine for ONE window edge. No timers: the owner calls `tick(now)`.
 * Cursor coordinates are relative to the window content; null = outside the window.
 */
export class EdgeMachine {
  private _mode: EdgeMode
  private _width: number
  /** Floating panel currently revealed (only meaningful in effective auto mode). */
  private revealed = false
  /** Revealed by keyboard; sticky until the cursor enters and leaves, or the next toggle. */
  private peeked = false
  /** Shortcut is being held (auto-repeat seen): peek until key-up. */
  private keyHeld = false
  private dwellSince: number | null = null
  private leftAt: number | null = null
  private cursor: Point | null = null
  private size: Size = { width: 0, height: 0 }
  private focused = true
  private forced = false
  private pointerIn = false
  private holds = 0
  /** Cursor speed toward THIS edge (px/ms) from the latest pointer events; 0 when unknown. */
  private approach = 0
  /** Cursor speed along THIS edge (px/ms, absolute); 0 when unknown or stale. */
  private along = 0

  constructor(
    readonly side: EdgeSide,
    init: { mode: EdgeMode; width: number },
    private timing: () => EdgeTiming = () => DEFAULT_EDGE_TIMING,
    /**
     * Extra depth from the window edge that still counts as "over the sidebar": the Space rail sits
     * between the edge and the tab column, so the revealed tab column covers lead + width.
     */
    private lead: () => number = () => 0,
  ) {
    this._mode = init.mode
    this._width = clampEdgeWidth(side, init.width)
  }

  // ── inputs ────────────────────────────────────────────────────────────────
  setCursor(p: Point | null): void {
    if (p) this.lastSeen = p
    this.cursor = p
  }
  /** Last in-window pointer position (to tell "left through the sidebar's own edge" from "left elsewhere"). */
  private lastSeen: Point | null = null
  /** The pointer left the window (or crossed between views) at this point. */
  noteLeaving(p: Point): void {
    this.lastSeen = p
  }
  setWindowSize(s: Size): void {
    this.size = s
  }
  setFocused(f: boolean): void {
    this.focused = f
  }
  setHoldCount(n: number): void {
    this.holds = Math.max(0, n)
  }
  setApproachSpeed(pxPerMs: number, alongPxPerMs = 0): void {
    this.approach = Number.isFinite(pxPerMs) ? pxPerMs : 0
    this.along = Number.isFinite(alongPxPerMs) ? Math.abs(alongPxPerMs) : 0
  }
  /**
   * The floating view is gone (another overlay took its place, or it was closed directly): forget the reveal so
   * the next trip to the edge opens it again instead of being "already open".
   */
  dismiss(): void {
    this.revealed = false
    this.peeked = false
    this.keyHeld = false
    this.pointerIn = false
    this.dwellSince = this.leftAt = null
  }
  /** End a keyboard peek (a click elsewhere dismisses it); it then hides like a hover reveal. */
  endPeek(): void {
    this.peeked = false
  }
    setPointerInside(inside: boolean): void {
    this.pointerIn = inside
  }
  setForceHidden(on: boolean): void {
    if (this.forced === on) return
    this.forced = on
    if (on) {
      // Entering focus mode hides whatever was floating or peeked.
      this.revealed = false
      this.peeked = false
      this.dwellSince = this.leftAt = null
    }
  }
  /** Returns true if the persisted state (mode) changed. */
  setMode(mode: EdgeMode): boolean {
    if (mode === this._mode) return false
    this._mode = mode
    this.revealed = false
    this.peeked = false
    this.keyHeld = false
    this.dwellSince = this.leftAt = null
    return true
  }
  /** Returns true if the width changed after clamping. */
  setWidth(w: number): boolean {
    const c = clampEdgeWidth(this.side, w)
    if (c === this._width) return false
    this._width = c
    return true
  }

  /**
   * The shortcut was pressed (`repeat` = key auto-repeat). A fresh press cycles
   * auto+hidden → peek → pinned → auto+hidden. Repeats peek while held; key-up
   * after a repeat hides again. Returns true if the persisted mode changed.
   */
  keyDown(repeat: boolean): boolean {
    if (repeat) {
      if (this.effectiveMode === 'auto') {
        this.keyHeld = true
        if (!this.revealed) {
          this.revealed = true
          this.leftAt = null
        }
      }
      return false
    }
    this.keyHeld = false
    if (this.forced) {
      // Focus mode: the shortcut only peeks / dismisses; it never changes the stored mode.
      this.peeked = this.revealed = !this.revealed
      this.leftAt = null
      return false
    }
    if (this._mode === 'pinned') return this.setMode('auto')
    if (!this.revealed) {
      this.revealed = true
      this.peeked = true
      this.leftAt = null
      return false
    }
    return this.setMode('pinned')
  }

  keyUp(): void {
    if (!this.keyHeld) return
    this.keyHeld = false
    this.peeked = false // a held press was a peek, not a tap
    // Hide now unless something else keeps it open.
    if (this.revealed && !this.occupied(this.cursor)) {
      this.revealed = false
      this.leftAt = null
    }
  }

  // ── derived ───────────────────────────────────────────────────────────────
  get mode(): EdgeMode {
    return this._mode
  }
  get width(): number {
    return this._width
  }
  private get effectiveMode(): EdgeMode {
    return this.forced ? 'auto' : this._mode
  }

  view(): EdgeView {
    const pinned = this.effectiveMode === 'pinned'
    const floating = !pinned && this.revealed
    return { mode: this._mode, width: this._width, visible: pinned || floating, floating }
  }

  /** Cursor is near this hidden edge (or a reveal is pending): warm the views up. */
  primed(): boolean {
    if (this.effectiveMode === 'pinned' || this.revealed) return false
    return this.dwellSince !== null || this.inColumn(this.cursor, PRIME_DISTANCE_PX)
  }

  /** When the next timed transition is due (reveal dwell / hide linger), or null if nothing is pending. */
  nextDeadline(): number | null {
    const t = this.timing()
    if (this.dwellSince !== null) return this.dwellSince + t.revealDelayMs
    if (this.leftAt !== null) return this.leftAt + t.hideDelayMs
    return null
  }

  /** True when a tick could change something soon (drives the fast poll rate). */
  isActive(): boolean {
    return this.dwellSince !== null || this.revealed
  }

  private edgeDistance(p: Point): number {
    return this.side === 'left' ? p.x : this.size.width - p.x
  }
  private inColumn(p: Point | null, depth: number): boolean {
    if (!p) return false
    if (p.y < 0 || p.y > this.size.height) return false
    const d = this.edgeDistance(p)
    return d >= 0 && d <= depth
  }
  private occupied(p: Point | null): boolean {
    const depth = this._width + this.lead() + (this.timing().leaveMarginPx ?? 0)
    return (
      this.pointerIn ||
      this.holds > 0 ||
      this.peeked ||
      this.keyHeld ||
      this.inColumn(p, depth) || // over the floating panel, or just past its edge
      // Out of the window through the sidebar's own side (overshooting the screen edge): still using it.
      (p === null && this.leftThroughEdge(depth))
    )
  }
  private leftThroughEdge(depth: number): boolean {
    const q = this.lastSeen
    if (!q) return false
    return this.edgeDistance(q) <= depth && (this.edgeDistance(q) <= 8 || q.y <= 8 || q.y >= this.size.height - 8)
  }

  /** Internal state for the opt-in edge trace (LUMEN_EDGE_TRACE). */
  debug(): Record<string, unknown> {
    return {
      mode: this._mode,
      revealed: this.revealed,
      peeked: this.peeked,
      keyHeld: this.keyHeld,
      pointerIn: this.pointerIn,
      holds: this.holds,
      focused: this.focused,
      forced: this.forced,
      cursor: this.cursor,
      lastSeen: this.lastSeen,
      approach: Math.round(this.approach * 1000) / 1000,
      along: Math.round(this.along * 1000) / 1000,
      dwellSince: this.dwellSince,
      leftAt: this.leftAt,
      occupied: this.revealed ? this.occupied(this.cursor) : undefined,
    }
  }

  /** Advance time. Returns true if the view changed. */
  tick(now: number): boolean {
    const before = this.view()
    const t = this.timing()
    if (this.effectiveMode === 'pinned') {
      this.revealed = this.peeked = false
      this.dwellSince = this.leftAt = null
    } else if (!this.revealed) {
      this.leftAt = null
      // Lumen need not be the active app: resting at (or flicking to) the edge opens the sidebar either way
      // (owner: it "doesn't open" right after using another app; the edge trace showed every miss was unfocused).
      const hot = this.inColumn(this.cursor, t.hotZonePx)
      // Heading for the edge and already close (or just flew out through it): reveal now, before the thin strip.
      const zone = Math.max(t.hotZonePx, t.approachZonePx ?? 0)
      const slidingNow = this.along >= SLIDE_MIN_PX_PER_MS && this.along > 2 * Math.max(0, this.approach)
      const heading = !slidingNow && this.approach >= Math.max(t.flickPxPerMs, t.approachFlickPxPerMs ?? 0)
      const near =
        this.inColumn(this.cursor, zone) ||
        (this.cursor === null && this.lastSeen !== null && this.lastSeen.y >= 0 && this.lastSeen.y <= this.size.height && this.edgeDistance(this.lastSeen) <= zone)
      if (heading && near) {
        this.revealed = true
        this.dwellSince = null
      } else if (!hot) this.dwellSince = null
      else {
        // Toward the edge: reveal now (0 ms). Sliding along the edge (scrolling, reaching for the Dock):
        // ignored, the dwell restarts. Resting in the zone: reveal after revealDelayMs.
        const sliding = this.along >= SLIDE_MIN_PX_PER_MS && this.along > 2 * Math.max(0, this.approach)
        const toward = !sliding && this.approach >= t.flickPxPerMs
        if (sliding) this.dwellSince = now
        else this.dwellSince ??= now
        if (toward || (!sliding && now - this.dwellSince >= t.revealDelayMs)) {
          this.revealed = true
          this.dwellSince = null
        }
      }
    } else {
      this.dwellSince = null
      // Cursor taking over from a keyboard peek: from now on it hides like a hover reveal.
      if (this.peeked && (this.pointerIn || this.inColumn(this.cursor, this._width + this.lead()))) this.peeked = false
      if (this.occupied(this.cursor)) this.leftAt = null
      else {
        this.leftAt ??= now
        if (now - this.leftAt >= t.hideDelayMs) {
          this.revealed = false
          this.leftAt = null
        }
      }
    }
    const after = this.view()
    return before.visible !== after.visible || before.floating !== after.floating
  }
}
