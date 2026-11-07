import type { Database } from 'better-sqlite3'

export interface InstallRow {
  profileId: string
  extensionId: string
  enabled: boolean
  pinned: boolean
  allowPrivate: boolean
  installedAt: number
  /** 'all' Spaces or only these Space ids (migration 9). */
  spaces: 'all' | string[]
  pinnedSpaceIds: string[]
}

interface Raw {
  profile_id: string
  extension_id: string
  enabled: number
  pinned: number
  allow_private: number
  installed_at: number
  spaces: string | null
  pinned_space_ids: string | null
}

function parseIds(v: string | null): string[] | null {
  if (!v) return null
  try {
    const a = JSON.parse(v) as unknown
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}

const fromRaw = (r: Raw): InstallRow => ({
  profileId: r.profile_id,
  extensionId: r.extension_id,
  enabled: r.enabled === 1,
  pinned: r.pinned === 1,
  allowPrivate: r.allow_private === 1,
  installedAt: r.installed_at,
  spaces: parseIds(r.spaces) ?? 'all',
  pinnedSpaceIds: parseIds(r.pinned_space_ids) ?? [],
})

/** extension_installs (migration 8). */
export class ExtensionsRepo {
  constructor(private readonly db: Database) {}

  list(profileId: string): InstallRow[] {
    return (this.db.prepare('SELECT * FROM extension_installs WHERE profile_id = ? ORDER BY installed_at, extension_id').all(profileId) as Raw[]).map(fromRaw)
  }
  get(profileId: string, extensionId: string): InstallRow | null {
    const r = this.db.prepare('SELECT * FROM extension_installs WHERE profile_id = ? AND extension_id = ?').get(profileId, extensionId) as Raw | undefined
    return r ? fromRaw(r) : null
  }
  /** Insert a fresh install (keeps the flags of an existing row). */
  add(profileId: string, extensionId: string, now: number): void {
    this.db
      .prepare('INSERT OR IGNORE INTO extension_installs (profile_id, extension_id, enabled, pinned, allow_private, installed_at) VALUES (?, ?, 1, 0, 0, ?)')
      .run(profileId, extensionId, now)
  }
  remove(profileId: string, extensionId: string): void {
    this.db.prepare('DELETE FROM extension_installs WHERE profile_id = ? AND extension_id = ?').run(profileId, extensionId)
  }
  setEnabled(profileId: string, extensionId: string, v: boolean): void {
    this.db.prepare('UPDATE extension_installs SET enabled = ? WHERE profile_id = ? AND extension_id = ?').run(v ? 1 : 0, profileId, extensionId)
  }
  setPinned(profileId: string, extensionId: string, v: boolean): void {
    this.db.prepare('UPDATE extension_installs SET pinned = ? WHERE profile_id = ? AND extension_id = ?').run(v ? 1 : 0, profileId, extensionId)
  }
  setAllowPrivate(profileId: string, extensionId: string, v: boolean): void {
    this.db.prepare('UPDATE extension_installs SET allow_private = ? WHERE profile_id = ? AND extension_id = ?').run(v ? 1 : 0, profileId, extensionId)
  }
  setSpaces(profileId: string, extensionId: string, spaces: 'all' | string[]): void {
    this.db
      .prepare('UPDATE extension_installs SET spaces = ? WHERE profile_id = ? AND extension_id = ?')
      .run(spaces === 'all' ? null : JSON.stringify(spaces), profileId, extensionId)
  }
  setPinnedSpaces(profileId: string, extensionId: string, ids: string[]): void {
    this.db.prepare('UPDATE extension_installs SET pinned_space_ids = ? WHERE profile_id = ? AND extension_id = ?').run(JSON.stringify(ids), profileId, extensionId)
  }
  pinnedCount(profileId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM extension_installs WHERE profile_id = ? AND pinned = 1').get(profileId) as { n: number }).n
  }
}
