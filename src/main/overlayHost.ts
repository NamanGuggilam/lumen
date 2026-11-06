import type { OverlayKind } from '../shared/ipc'

/** The minimal surface OverlayHost needs; a WebContentsView in prod, a fake in tests. */
export interface OverlaySurface {
  setVisible(visible: boolean): void
  getVisible(): boolean
  /** Re-add to the parent so it is topmost. */
  bringToFront(): void
  focus(): void
}

export interface Focusable {
  focus(): void
}

/**
 * Owns the overlay layer's visibility. Invariant: when no overlay is open the
 * surface is invisible (setVisible(false)), so it can never swallow clicks,
 * scrolling or focus from the page. Closing returns focus to the page.
 */
export class OverlayHost {
  private current: OverlayKind | null = null
  private seq = 0

  constructor(
    private readonly surface: OverlaySurface,
    private readonly focusTarget: () => Focusable | null,
  ) {
    this.surface.setVisible(false)
  }

  get kind(): OverlayKind | null {
    return this.current
  }

  get isOpen(): boolean {
    return this.current !== null
  }

  /** Returns the sequence number for this opening (used to match async snapshot/paint acks). */
  open(kind: OverlayKind, opts: { focus?: boolean } = {}): number {
    this.current = kind
    this.seq++
    this.surface.bringToFront()
    this.surface.setVisible(true)
    if (opts.focus ?? true) this.surface.focus()
    return this.seq
  }

  /** `refocus: false` for passive overlays (toasts) that never took focus. */
  close(opts: { refocus?: boolean } = {}): void {
    if (this.current === null && !this.surface.getVisible()) return
    this.current = null
    this.surface.setVisible(false)
    if (opts.refocus ?? true) this.focusTarget()?.focus()
  }

  get currentSeq(): number {
    return this.seq
  }
}
