import type { ArchivedTab, ID, Tab, Toast } from '../../shared/model'
import type { Settings } from '../../shared/settings'
import type { BrowserModel } from './browserModel'

const HOUR = 3600e3

/** Tabs that should be auto-archived now. Pure. */
export function selectTabsToArchive(args: {
  tabs: readonly Tab[]
  activeTabIds: Iterable<ID>
  audibleTabIds: Iterable<ID>
  now: number
  archive: Settings['archive']
}): ID[] {
  const { archive, now } = args
  if (!archive.enabled) return []
  const active = new Set(args.activeTabIds)
  const audible = new Set(args.audibleTabIds)
  const threshold = archive.afterHours * HOUR
  return args.tabs
    .filter(
      (t) =>
        !t.pinned &&
        !t.favoriteId && // Favorites never auto-archive (Done only puts them to sleep)
        t.snoozedUntil === undefined && // snoozed tabs are parked, not stale
        !active.has(t.id) &&
        !(archive.exemptAudible && audible.has(t.id)) &&
        now - t.lastFocusedAt >= threshold,
    )
    .map((t) => t.id)
}

/**
 * When `countClosedTime` is off, time the browser was closed must not count: shift lastFocusedAt
 * forward by the closed gap for tabs last focused at or before `lastSeenAt`. Returns new objects;
 * input is untouched. When on (or no gap), returns the tabs unchanged.
 */
export function adjustForClosedTime<T extends Pick<Tab, 'lastFocusedAt'>>(
  tabs: readonly T[],
  args: { lastSeenAt: number; now: number; countClosedTime: boolean },
): T[] {
  const gap = args.now - args.lastSeenAt
  if (args.countClosedTime || gap <= 0) return [...tabs]
  return tabs.map((t) => (t.lastFocusedAt <= args.lastSeenAt ? { ...t, lastFocusedAt: t.lastFocusedAt + gap } : t))
}

/** Removes the tabs from the model and returns archive records for storage. */
export function archiveTabs(model: BrowserModel, ids: ID[], reason: ArchivedTab['reason']): ArchivedTab[] {
  const archivedAt = model.now()
  return model.removeTabs(ids).map((t) => {
    const a: ArchivedTab = { id: t.id, spaceId: t.spaceId, url: t.url, title: t.title, archivedAt, reason }
    if (t.parentId) a.parentId = t.parentId
    if (t.faviconUrl !== undefined) a.faviconUrl = t.faviconUrl
    return a
  })
}

/** Toast "N tabs archived" (the UI appends the "· Restore" action). Returns null for an empty list (nothing to show). */
export function buildArchiveToast(archived: readonly ArchivedTab[], id?: string): Toast | null {
  if (archived.length === 0) return null
  const n = archived.length
  const first = archived[0]!
  return {
    id: id ?? `archived-${first.archivedAt}-${first.id}`,
    kind: 'archived',
    text: `${n} ${n === 1 ? 'tab' : 'tabs'} archived`,
    archivedIds: archived.map((a) => a.id),
  }
}
