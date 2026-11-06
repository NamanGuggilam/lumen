import type { Toast } from '../../shared/model'

/** How often due snoozes are checked. */
export const SNOOZE_CHECK_MS = 30_000

export interface SnoozeSchedulerDeps {
  /** Ids of snoozed tabs due at `now`. */
  due: (now: number) => string[]
  /** Called with each non-empty batch of due ids. */
  onDue: (ids: string[]) => void
  now?: () => number
  setInterval?: (fn: () => void, ms: number) => unknown
  clearInterval?: (h: unknown) => void
  intervalMs?: number
}

/** Polls for due snoozes: once on `start()` (covers snoozes that expired while closed) then every 30s. */
export class SnoozeScheduler {
  private handle: unknown = null
  constructor(private readonly deps: SnoozeSchedulerDeps) {}

  start(): void {
    if (this.handle !== null) return
    this.tick()
    const si = this.deps.setInterval ?? ((fn, ms) => setInterval(fn, ms))
    this.handle = si(() => this.tick(), this.deps.intervalMs ?? SNOOZE_CHECK_MS)
  }

  stop(): void {
    if (this.handle === null) return
    const ci = this.deps.clearInterval ?? ((h) => clearInterval(h as NodeJS.Timeout))
    ci(this.handle)
    this.handle = null
  }

  /** One check. Returns the ids handed to `onDue`. */
  tick(): string[] {
    const ids = this.deps.due((this.deps.now ?? Date.now)())
    if (ids.length) this.deps.onDue(ids)
    return ids
  }
}

/** One toast per wake batch. `titles` are the display titles of the woken tabs, in id order. */
export function buildWakeToast(ids: readonly string[], titles: readonly string[], now: number): Toast | null {
  if (ids.length === 0) return null
  const one = ids.length === 1
  return {
    id: `snoozed-${now}-${ids[0]}`,
    kind: 'snoozed',
    text: one ? `“${titles[0] ?? 'Tab'}” is back` : `${ids.length} snoozed tabs are back`,
    archivedIds: [],
    tabId: ids[0],
  }
}
