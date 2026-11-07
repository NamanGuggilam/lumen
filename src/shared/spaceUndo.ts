/**
 * Space delete is a soft delete: the Space leaves the sidebar at once, an "Undo" toast shows, and the
 * Space is purged for good when the toast goes away. This file holds the pure parts.
 */
import type { ID, Toast } from './model'

/**
 * Backstop only: the toast card dismisses itself after its own timer (which pauses while the pointer
 * is over it) and that dismissal purges the Space. If nothing ever dismisses the toast (renderer gone),
 * the Space is purged after this long.
 */
export const SPACE_UNDO_MAX_MS = 60_000

export const SPACE_DELETED_TOAST_PREFIX = 'space-deleted-'
export const spaceDeletedToastId = (spaceId: ID): string => `${SPACE_DELETED_TOAST_PREFIX}${spaceId}`

/** "Space deleted · Undo" (the Undo link is drawn by the toast card for kind 'spaceDeleted'). */
export function buildSpaceDeletedToast(spaceId: ID): Toast {
  return { id: spaceDeletedToastId(spaceId), kind: 'spaceDeleted', text: 'Space deleted', archivedIds: [], spaceId }
}

/** Text of the refusal toast for ⌘W / Done on a locked tab. */
export const LOCKED_CLOSE_TOAST_TEXT = 'Locked: unlock to close'

/** Which Space ⌘Z restores: the newest delete whose toast is still showing. */
export function undoableSpaceId(toasts: readonly Toast[]): ID | null {
  for (let i = toasts.length - 1; i >= 0; i--) {
    const t = toasts[i]!
    if (t.kind === 'spaceDeleted' && t.spaceId) return t.spaceId
  }
  return null
}

/**
 * The undo window: soft-deleted payloads waiting to be restored or purged. `T` is whatever the owner
 * needs to restore (the model backup). Time is injected so it is testable.
 */
export class UndoWindow<T> {
  private readonly items = new Map<ID, { value: T; at: number }>()
  constructor(
    private readonly now: () => number,
    private readonly maxMs: number = SPACE_UNDO_MAX_MS,
  ) {}

  add(id: ID, value: T): void {
    this.items.set(id, { value, at: this.now() })
  }
  has(id: ID): boolean {
    return this.items.has(id)
  }
  /** Take it out for restoring; null when it was purged, expired or never existed. */
  take(id: ID): T | null {
    const v = this.items.get(id)
    this.items.delete(id)
    return v && this.now() - v.at <= this.maxMs ? v.value : null
  }
  /** Drop one for good (toast dismissed). Returns it so the caller can finish purging. */
  purge(id: ID): T | null {
    const v = this.items.get(id)
    this.items.delete(id)
    return v?.value ?? null
  }
  /** Ids past the window (for the backstop timer). */
  expired(): ID[] {
    const t = this.now()
    return [...this.items].filter(([, v]) => t - v.at > this.maxMs).map(([id]) => id)
  }
  get size(): number {
    return this.items.size
  }
}
