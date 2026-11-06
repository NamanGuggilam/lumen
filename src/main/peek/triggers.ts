import { sameSite } from './sameSite'

export interface PeekTriggerSettings {
  fromLockedTabs: boolean
  modifierClick: boolean
}

export function isPeekableUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

export interface PeekIntentInput {
  kind: 'navigate' | 'window'
  url: string
  /** The opener's current URL. */
  openerUrl: string
  openerLocked: boolean
  /** setWindowOpenHandler disposition (window kind only). */
  disposition?: string
  /** A ⌘⇧ (Ctrl+Shift) mouse-down was just seen on the opener. */
  modifierDown: boolean
  settings: PeekTriggerSettings
}

/**
 * Should this link open in Peek instead of its default handling?
 * - Locked tab, different site: main-frame navigation or new window.
 * - Modifier click: only `foreground-tab` AND a tracked ⌘⇧ mouse-down (never a bare script window.open).
 */
export function shouldPeek(i: PeekIntentInput): boolean {
  if (!isPeekableUrl(i.url)) return false
  if (i.kind === 'window' && i.disposition === 'foreground-tab' && i.settings.modifierClick && i.modifierDown) return true
  if (i.openerLocked && i.settings.fromLockedTabs && !sameSite(i.openerUrl, i.url)) {
    if (i.kind === 'navigate') return true
    return i.disposition !== 'background-tab'
  }
  return false
}

/** Tracks the last ⌘⇧ (Ctrl+Shift off macOS) mouse-down on a tab's WebContents via `before-mouse-event`. */
export class ModifierTracker {
  private downAt = 0
  /** True once any mouse event reached us, i.e. `before-mouse-event` works. */
  seenEvents = false

  constructor(
    private readonly mac: boolean,
    private readonly now: () => number = Date.now,
    /** How long a mouse-down stays valid for the window-open it causes. */
    private readonly windowMs = 1500,
  ) {}

  onMouse(m: { type: string; modifiers?: readonly string[] }): void {
    this.seenEvents = true
    if (m.type !== 'mouseDown') return
    const mods = m.modifiers ?? []
    const primary = this.mac ? mods.some((x) => x === 'meta' || x === 'command' || x === 'cmd') : mods.some((x) => x === 'control' || x === 'ctrl')
    this.downAt = primary && mods.includes('shift') ? this.now() : 0
  }

  /** Consumes the flag: one click opens at most one Peek. */
  consume(): boolean {
    const ok = this.seenEvents && this.downAt > 0 && this.now() - this.downAt <= this.windowMs
    this.downAt = 0
    return ok
  }
}
