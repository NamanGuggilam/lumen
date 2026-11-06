import type { ID } from '../../shared/model'

export interface SuspendInput {
  liveIds: Iterable<ID>
  /** Every tab currently on screen, split panes included. */
  shownIds: Iterable<ID>
  lastShownAt: ReadonlyMap<ID, number>
  now: number
  /** `tabs.discardAfterMin`; null disables suspension. */
  afterMin: number | null
  exempt: { locked: ReadonlySet<ID>; audible: ReadonlySet<ID>; panelIds: ReadonlySet<ID> }
}

/** Live tabs idle for at least `afterMin` minutes that are safe to discard. */
export function selectTabsToSuspend(i: SuspendInput): ID[] {
  if (i.afterMin == null) return []
  const cutoff = i.now - i.afterMin * 60_000
  const shown = new Set(i.shownIds)
  const out: ID[] = []
  for (const id of i.liveIds) {
    if (shown.has(id) || i.exempt.locked.has(id) || i.exempt.audible.has(id) || i.exempt.panelIds.has(id)) continue
    if ((i.lastShownAt.get(id) ?? 0) < cutoff) out.push(id)
  }
  return out
}
