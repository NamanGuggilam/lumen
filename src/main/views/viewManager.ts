import type { View, WebContentsView } from 'electron'
import { showsCard, type ID, type Tab } from '../../shared/model'
import type { Rect } from '../../shared/ipc'
import { LiveTab, type LiveTabCallbacks } from './liveTab'

export type LiveTabFactory = (id: ID, tab: Tab, partition: string, cb: LiveTabCallbacks, adopt?: WebContentsView) => LiveTab

/** Max time to wait for the page to report its scroll position before discarding anyway. */
const SCROLL_CAPTURE_TIMEOUT_MS = 250

interface SavedScroll {
  url: string
  x: number
  y: number
}

/**
 * Owns tab WebContentsViews. Tabs are created lazily (`ensureLive`) and only
 * the shown ones are attached to the window, inserted just above the chrome
 * view (index 1) so the overlay view always stays on top.
 */
export class ViewManager {
  private readonly live = new Map<ID, LiveTab>()
  private attached = new Set<ID>()
  /** Last target rect per view, so identical re-layouts don't interrupt animations. */
  private readonly lastRect = new Map<ID, Rect>()
  /** Scroll positions captured at suspension, restored once when the tab is live and loaded again. */
  private readonly scroll = new Map<ID, SavedScroll>()
  private readonly suspended = new Set<ID>()

  constructor(
    private readonly parent: View,
    private readonly cb: LiveTabCallbacks,
    private readonly factory: LiveTabFactory = (id, tab, partition, c, adopt) => new LiveTab(id, tab, partition, c, adopt),
  ) {}

  /** True from a `discard(id, { saveScroll: true })` until the tab is made live again. */
  wasSuspended(id: ID): boolean {
    return this.suspended.has(id)
  }

  /** Forget suspension state for a tab that is gone for good. */
  forget(id: ID): void {
    this.scroll.delete(id)
    this.suspended.delete(id)
  }

  /** Move keyboard focus to a shown pane. */
  focus(id: ID): void {
    const lt = this.live.get(id)
    if (lt && this.attached.has(id) && !lt.runtime.crashed && !lt.wc.isDestroyed()) lt.wc.focus()
  }

  get(id: ID): LiveTab | undefined {
    return this.live.get(id)
  }

  isLive(id: ID): boolean {
    return this.live.has(id)
  }

  liveIds(): ID[] {
    return [...this.live.keys()]
  }

  ensureLive(tab: Tab, partition: string): LiveTab {
    let lt = this.live.get(tab.id)
    if (!lt) {
      lt = this.factory(tab.id, tab, partition, this.cb)
      this.live.set(tab.id, lt)
      this.suspended.delete(tab.id)
      this.armScrollRestore(tab.id, lt)
    }
    return lt
  }

  /** Peek → tab: wrap an already-loaded view (no reload). Replaces any existing live view for the id. */
  adopt(tab: Tab, partition: string, view: WebContentsView): LiveTab {
    if (this.live.has(tab.id)) void this.discard(tab.id)
    const lt = this.factory(tab.id, tab, partition, this.cb, view)
    this.live.set(tab.id, lt)
    this.suspended.delete(tab.id)
    return lt
  }

  /** Attach exactly these tabs at these rects; detach everything else. */
  /** `animate`: glide existing panes to their new rects (native, compositor-driven). New panes appear in place. */
  show(panes: { id: ID; rect: Rect }[], radius = 0, animate?: { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' }): void {
    const want = new Set(panes.map((p) => p.id))
    for (const id of this.attached) {
      if (!want.has(id)) {
        const lt = this.live.get(id)
        if (lt) this.parent.removeChildView(lt.view)
        this.lastRect.delete(id)
      }
    }
    for (const { id, rect } of panes) {
      const lt = this.live.get(id)
      if (!lt) continue
      const isNew = !this.attached.has(id)
      if (isNew) this.parent.addChildView(lt.view, 1)
      // Re-applying the same target must not cancel a running animation (a plain setBounds jumps to the end).
      const prev = this.lastRect.get(id)
      const same = prev && prev.x === rect.x && prev.y === rect.y && prev.width === rect.width && prev.height === rect.height
      if (!same || isNew) {
        if (animate && !isNew) lt.view.setBounds(rect, { animate })
        else lt.view.setBounds(rect)
      }
      this.lastRect.set(id, rect)
      lt.view.setBorderRadius(radius)
      lt.view.setVisible(!showsCard(lt.runtime))
    }
    this.attached = new Set([...want].filter((id) => this.live.has(id)))
  }

  /** After the next load finishes on the same URL, scroll back to where the page was suspended. One shot. */
  private armScrollRestore(id: ID, lt: LiveTab): void {
    const saved = this.scroll.get(id)
    if (!saved) return
    this.scroll.delete(id)
    if (saved.x === 0 && saved.y === 0) return
    lt.wc.once('did-finish-load', () => {
      if (lt.wc.isDestroyed() || lt.wc.getURL() !== saved.url) return
      void lt.wc.executeJavaScript(`window.scrollTo(${saved.x}, ${saved.y})`).catch(() => {})
    })
  }

  private async captureScroll(lt: LiveTab): Promise<SavedScroll | null> {
    try {
      if (lt.wc.isDestroyed() || lt.runtime.crashed) return null
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<null>((r) => {
        timer = setTimeout(() => r(null), SCROLL_CAPTURE_TIMEOUT_MS)
      })
      const pos = (await Promise.race([lt.wc.executeJavaScript('[scrollX, scrollY]'), timeout]).finally(() =>
        clearTimeout(timer),
      )) as unknown
      if (!Array.isArray(pos) || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) return null
      return { url: lt.wc.getURL(), x: Math.round(pos[0]), y: Math.round(pos[1]) }
    } catch {
      return null
    }
  }

  /**
   * Destroy a live tab. With `saveScroll`, first capture its scroll position (short timeout, failures
   * ignored) and mark it suspended. If the tab is shown again while capturing, it is left alone.
   * Without options this is synchronous work (the returned promise is already resolved).
   */
  /** On screen now (the page you are on, or one side of a split). */
  isAttached(id: ID): boolean {
    return this.attached.has(id)
  }

  async discard(id: ID, opts?: { saveScroll?: boolean }): Promise<void> {
    const lt = this.live.get(id)
    if (!lt) return
    if (opts?.saveScroll) {
      const saved = await this.captureScroll(lt)
      if (this.live.get(id) !== lt || this.attached.has(id)) return
      if (saved) this.scroll.set(id, saved)
      else this.scroll.delete(id)
      this.suspended.add(id)
    } else {
      this.forget(id)
    }
    if (this.attached.has(id)) this.parent.removeChildView(lt.view)
    this.attached.delete(id)
    this.live.delete(id)
    lt.destroy()
  }

  destroyAll(): void {
    for (const id of [...this.live.keys()]) void this.discard(id)
  }
}
