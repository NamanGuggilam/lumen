import type { Database } from 'better-sqlite3'
import { isPromptKind, type PermissionDecision, type PromptKind, type SitePermission } from '../../shared/permissions'

export type { SitePermission } from '../../shared/permissions'

/** Remembered per-site decisions (SQLite `site_permissions`, migration 4). */
export class PermissionStore {
  constructor(private readonly db: Database) {}

  get(origin: string, kind: PromptKind): PermissionDecision | undefined {
    const row = this.db.prepare('SELECT decision FROM site_permissions WHERE origin = ? AND permission = ?').get(origin, kind) as
      | { decision: PermissionDecision }
      | undefined
    return row?.decision
  }

  set(origin: string, kind: PromptKind, decision: PermissionDecision, now = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO site_permissions (origin, permission, decision, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(origin, permission) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`,
      )
      .run(origin, kind, decision, now)
  }

  remove(origin: string, kind: PromptKind): void {
    this.db.prepare('DELETE FROM site_permissions WHERE origin = ? AND permission = ?').run(origin, kind)
  }

  clear(): void {
    this.db.prepare('DELETE FROM site_permissions').run()
  }

  list(): SitePermission[] {
    const rows = this.db.prepare('SELECT origin, permission, decision, updated_at AS updatedAt FROM site_permissions ORDER BY origin, permission').all() as SitePermission[]
    return rows.filter((r) => isPromptKind(r.permission))
  }
}
