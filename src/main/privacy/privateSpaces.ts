import type { Database } from 'better-sqlite3'
import type { ChangeBatch } from '../db'
import type { ArchivedTab, ID, Tab, WindowSession } from '../../shared/model'

/**
 * Private Spaces are session-only: the Space row, its tabs, its Done/closed entries, its archive and
 * its history never reach disk. They live in memory (model + in-memory partition) and vanish when the
 * Space is deleted or the app quits. These helpers are the single place that rule is enforced.
 */

/** Persistable copy of a change batch: private Spaces/tabs become deletes (clears rows from older builds too). */
export function scrubChanges(batch: ChangeBatch, privateSpaceIds: ReadonlySet<ID>): ChangeBatch {
  const spaces = batch.upsert?.spaces ?? []
  const tabs = batch.upsert?.tabs ?? []
  const privSpaces = new Set([...privateSpaceIds, ...spaces.filter((s) => s.private).map((s) => s.id)])
  const keepSpaces = spaces.filter((s) => !privSpaces.has(s.id))
  const privTabs = tabs.filter((t) => privSpaces.has(t.spaceId))
  const keepTabs = tabs.filter((t) => !privSpaces.has(t.spaceId))
  const folders = batch.upsert?.folders ?? []
  const privFolders = folders.filter((f) => privSpaces.has(f.spaceId))
  return {
    upsert: { ...batch.upsert, spaces: keepSpaces, folders: folders.filter((f) => !privSpaces.has(f.spaceId)), tabs: keepTabs },
    delete: {
      ...batch.delete,
      folders: [...(batch.delete?.folders ?? []), ...privFolders.map((f) => f.id)],
      tabs: [...(batch.delete?.tabs ?? []), ...privTabs.map((t) => t.id)],
      spaces: [...(batch.delete?.spaces ?? []), ...spaces.filter((s) => s.private).map((s) => s.id)],
    },
  }
}

export function scrubTabs<T extends Pick<Tab, 'spaceId'>>(tabs: T[], privateSpaceIds: ReadonlySet<ID>): T[] {
  return tabs.filter((t) => !privateSpaceIds.has(t.spaceId))
}

export function scrubSession(s: WindowSession, privateSpaceIds: ReadonlySet<ID>, firstNormalSpace: ID | null): WindowSession {
  const activeTabBySpace: Record<ID, ID> = {}
  for (const [space, tab] of Object.entries(s.activeTabBySpace)) if (!privateSpaceIds.has(space)) activeTabBySpace[space] = tab
  const out: WindowSession = {
    ...s,
    activeSpaceId: s.activeSpaceId && privateSpaceIds.has(s.activeSpaceId) ? firstNormalSpace : s.activeSpaceId,
    activeTabBySpace,
  }
  if (s.splits) out.splits = Object.fromEntries(Object.entries(s.splits).filter(([space]) => !privateSpaceIds.has(space)))
  return out
}

/** Delete anything a private Space left on disk (older builds persisted it). Runs before the model loads. */
export function purgeStoredPrivate(raw: Database): number {
  return raw.transaction(() => {
    raw.prepare('DELETE FROM archived_tabs WHERE space_id IN (SELECT id FROM spaces WHERE private = 1)').run()
    return raw.prepare('DELETE FROM spaces WHERE private = 1').run().changes // tabs cascade
  })()
}

/** In-memory Done list for private Spaces (restorable this session, never written anywhere). */
export class PrivateArchive {
  private items: ArchivedTab[] = []
  add(a: ArchivedTab[]): void {
    this.items.push(...a)
  }
  list(): ArchivedTab[] {
    return [...this.items].sort((x, y) => y.archivedAt - x.archivedAt)
  }
  take(ids: ID[]): ArchivedTab[] {
    const want = new Set(ids)
    const hit = this.items.filter((a) => want.has(a.id))
    this.items = this.items.filter((a) => !want.has(a.id))
    return hit
  }
  dropSpace(spaceId: ID): void {
    this.items = this.items.filter((a) => a.spaceId !== spaceId)
  }
}
