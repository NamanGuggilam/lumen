import type { ArchivedTab, ID, Tab, Toast } from '../../shared/model'
import type { BrowserModel } from './browserModel'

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
