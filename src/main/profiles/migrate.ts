/**
 * Startup side of the Spaces -> profiles migration: fs + SQLite, no Electron. Runs once (kv flag), before any
 * session is created. It writes only the `profiles` table and `spaces.profile_id`; partition directories are
 * only read (never deleted, moved or copied).
 */
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'better-sqlite3'
import { planProfiles, type PlanSpace } from './plan'

export const PROFILES_MIGRATED_KEY = 'profiles_migrated'

/** True when the directory exists and holds at least one file (recursively). */
export function dirHasFiles(dir: string): boolean {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return false
  }
  for (const name of entries) {
    const p = join(dir, name)
    try {
      const st = statSync(p)
      if (st.isFile()) return true
      if (st.isDirectory() && dirHasFiles(p)) return true
    } catch {
      /* unreadable entry: ignore */
    }
  }
  return false
}

/** userData/Partitions/<partition without "persist:"> (Chromium lowercases the name). */
export function partitionHasData(userDataDir: string, partition: string): boolean {
  const name = partition.replace(/^persist:/, '')
  const base = join(userDataDir, 'Partitions')
  return dirHasFiles(join(base, name)) || dirHasFiles(join(base, name.toLowerCase()))
}

/**
 * Copy lumen.db to lumen.db.pre-profiles-<timestamp> before the profiles schema is applied.
 * Only for an existing database that already has Spaces and has not been migrated. Returns the backup path.
 */
export function backupBeforeProfiles(raw: Database, dbPath: string, now = Date.now()): string | null {
  if (dbPath === ':memory:' || !existsSync(dbPath)) return null
  const version = raw.pragma('user_version', { simple: true }) as number
  if (version >= 7) return null
  const hasSpaces = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='spaces'").get()
  if (!hasSpaces || !raw.prepare('SELECT 1 FROM spaces LIMIT 1').get()) return null
  raw.pragma('wal_checkpoint(TRUNCATE)')
  const dest = `${dbPath}.pre-profiles-${now}`
  copyFileSync(dbPath, dest)
  return dest
}

/** Idempotent. Returns the one-line summary when it ran, null when already done. */
export function migrateToProfiles(raw: Database, userDataDir: string, newId: () => string, now = Date.now()): string | null {
  const done = raw.prepare('SELECT value FROM kv WHERE key = ?').get(PROFILES_MIGRATED_KEY)
  if (done) return null
  const rows = raw.prepare('SELECT id, name, partition, kind, private FROM spaces ORDER BY sort_order, created_at').all() as {
    id: string
    name: string
    partition: string
    kind: string
    private: number
  }[]
  const spaces: PlanSpace[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    partition: r.partition,
    private: r.private === 1,
    kind: r.kind === 'inbox' ? 'inbox' : r.kind === 'quick' ? 'quick' : 'normal',
  }))
  const plan = planProfiles({ spaces, hasData: (p) => partitionHasData(userDataDir, p), newId })
  raw.transaction(() => {
    const ins = raw.prepare('INSERT OR IGNORE INTO profiles (id, name, partition, color, created_at) VALUES (?, ?, ?, ?, ?)')
    for (const p of plan.profiles) ins.run(p.id, p.name, p.partition, p.color, now)
    const set = raw.prepare('UPDATE spaces SET profile_id = ? WHERE id = ?')
    for (const [spaceId, profileId] of Object.entries(plan.assignments)) set.run(profileId, spaceId)
    raw.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(PROFILES_MIGRATED_KEY, JSON.stringify(now))
  })()
  return plan.summary
}

