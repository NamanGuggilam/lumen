import type { WebContents, WebContentsView } from 'electron'
import type { ID } from '../../shared/model'
import type { Rect } from '../../shared/ipc'
import { controlBarRect, PEEK_ENTER_SCALE, peekRect, scaleRect } from './geometry'
import { displayDomain } from './sameSite'
import { isPeekableUrl } from './triggers'

export type PeekAnim = { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' }

/** What the host needs from a Peek view (real: peekView.ts; tests: fakes). */
export interface PeekView {
  readonly view: WebContentsView
  readonly wc: WebContents
  setBounds(rect: Rect, animate?: PeekAnim): void
  setBorderRadius(radius: number): void
  setVisible(visible: boolean): void
  /** Stop reporting to the host (listeners removed) without destroying: used when the WebContents is adopted by a tab. */
  release(): void
  /** Close the WebContents. */
  destroy(): void
}

export interface PeekViewEvents {
  onTitle(title: string): void
  onFavicon(url: string): void
  onUrl(url: string): void
}

export type PeekViewFactory = (url: string, partition: string, events: PeekViewEvents) => PeekView

export type PeekPhase = 'open' | 'closing'

/** Everything the renderer needs to draw the frame. */
export interface PeekState {
  url: string
  title: string
  faviconUrl: string | null
  domain: string
  openerTabId: ID
  phase: PeekPhase
  cardRect: Rect | null
  barRect: Rect | null
}

export interface PeekExpandEvent {
  target: 'tab' | 'split'
  /** The live view; ownership transfers to the receiver (feed it to `LiveTab` as `adopt`). */
  view: PeekView
  openerTabId: ID
  partition: string
  url: string
  title: string
  faviconUrl: string | null
}

export interface PeekHostHooks {
  /** State changed: push a snapshot. */
  onChange(): void
  /** Expand: create a tab around `e.view.view`, placed after the opener; for 'split' then open split with the opener. */
  onExpand(e: PeekExpandEvent): void
}

export interface PeekHostOptions {
  /** Native corner radius for the card (= --radius-dialog). */
  radius: number
}

/** Owns at most one Peek view. Pure state machine over an injected view factory. */
export class PeekHost {
  private current: {
    view: PeekView
    openerTabId: ID
    partition: string
    url: string
    title: string
    faviconUrl: string | null
    phase: PeekPhase
  } | null = null
  private content: Rect | null = null
  private card: Rect | null = null

  constructor(
    private readonly factory: PeekViewFactory,
    private readonly hooks: PeekHostHooks,
    private readonly opts: PeekHostOptions,
  ) {}

  /** Open (or replace) Peek. Returns false for non-http(s) URLs. */
  open(url: string, openerTabId: ID, partition: string): boolean {
    if (!isPeekableUrl(url)) return false
    this.destroyCurrent()
    const events: PeekViewEvents = {
      onTitle: (title) => this.patch({ title }),
      onFavicon: (faviconUrl) => this.patch({ faviconUrl }),
      onUrl: (u) => this.patch({ url: u }),
    }
    const view = this.factory(url, partition, events)
    this.current = { view, openerTabId, partition, url, title: '', faviconUrl: null, phase: 'open' }
    view.setBorderRadius(this.opts.radius)
    if (this.content) {
      // Start slightly small; the following layout(…, anim) grows it into place.
      this.card = peekRect(this.content)
      view.setBounds(scaleRect(this.card, PEEK_ENTER_SCALE))
    }
    this.hooks.onChange()
    return true
  }

  isOpen(): boolean {
    return this.current !== null
  }

  /** Begin closing: the overlay plays its exit, then calls `finishClose()`. */
  close(): void {
    const c = this.current
    if (!c || c.phase === 'closing') return
    c.phase = 'closing'
    if (this.card) c.view.setBounds(scaleRect(this.card, PEEK_ENTER_SCALE))
    this.hooks.onChange()
  }

  /** Exit handshake done (or no animation): destroy the view. */
  finishClose(): void {
    if (!this.current) return
    this.destroyCurrent()
    this.hooks.onChange()
  }

  /** Promote the page into a tab (and optionally split). The WebContents is handed over, not reloaded. */
  expand(target: 'tab' | 'split'): void {
    const c = this.current
    if (!c || c.phase === 'closing') return
    this.current = null
    this.card = null
    c.view.release()
    this.hooks.onExpand({
      target,
      view: c.view,
      openerTabId: c.openerTabId,
      partition: c.partition,
      url: c.url,
      title: c.title,
      faviconUrl: c.faviconUrl,
    })
    this.hooks.onChange()
  }

  /** Position the card for the given page area. `anim` glides it (open/close durations). */
  layout(contentRect: Rect, anim?: PeekAnim): void {
    this.content = contentRect
    this.card = peekRect(contentRect)
    const c = this.current
    if (!c) return
    c.view.setVisible(true)
    c.view.setBounds(c.phase === 'closing' ? scaleRect(this.card, PEEK_ENTER_SCALE) : this.card, anim)
    this.hooks.onChange()
  }

  state(): PeekState | null {
    const c = this.current
    if (!c) return null
    return {
      url: c.url,
      title: c.title,
      faviconUrl: c.faviconUrl,
      domain: displayDomain(c.url),
      openerTabId: c.openerTabId,
      phase: c.phase,
      cardRect: this.card,
      barRect: this.card ? controlBarRect(this.card) : null,
    }
  }

  /** The Peek page's WebContents (for the integrator's input/shortcut hooks), or null. */
  webContents(): WebContents | null {
    return this.current?.view.wc ?? null
  }

  /** The native view, to attach to the window. */
  view(): WebContentsView | null {
    return this.current?.view.view ?? null
  }

  private patch(p: Partial<{ url: string; title: string; faviconUrl: string | null }>): void {
    if (!this.current) return
    Object.assign(this.current, p)
    this.hooks.onChange()
  }

  private destroyCurrent(): void {
    const c = this.current
    this.current = null
    if (c) {
      c.view.release()
      c.view.destroy()
    }
  }
}
