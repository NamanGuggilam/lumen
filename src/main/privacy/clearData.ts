import type { Session } from 'electron'
import type { Database } from 'better-sqlite3'
import { frecencyScore, FRECENCY_SAMPLE_SIZE } from '../../shared/frecency'

export type ClearRange = 'hour' | 'day' | 'week' | 'all'

export interface ClearOptions {
  history: boolean
  cookies: boolean
  cache: boolean
  archive: boolean
  range: ClearRange
}

export interface ClearDeps {
  /** Only `raw` is used (history/archived rows are deleted with SQL so partial ranges work). */
  db: { raw: Database }
  /** Every Lumen session: all Spaces, Inbox, private Spaces and persist:panels. */
  sessions: () => Session[]
  now?: () => number
}

export interface ClearResult {
  historyRemoved: number
  archiveRemoved: number
  /** False when a time range was requested but Electron cannot honor it for that data type. */
  cookiesRangeHonored: boolean
  cacheRangeHonored: boolean
}

const RANGE_MS: Record<Exclude<ClearRange, 'all'>, number> = {
  hour: 60 * 60_000,
  day: 24 * 60 * 60_000,
  week: 7 * 24 * 60 * 60_000,
}

/** Start of the range in epoch ms; null = everything. */
export function rangeStart(range: ClearRange, now: number): number | null {
  return range === 'all' ? null : now - RANGE_MS[range]
}

/** Delete history visits at/after `since` (null = all). Returns number of history rows removed. */
export function clearHistory(raw: Database, since: number | null, now: number): number {
  return raw.transaction(() => {
    if (since === null) {
      const n = (raw.prepare('SELECT COUNT(*) AS n FROM history').get() as { n: number }).n
      raw.prepare('DELETE FROM history').run() // visits cascade; FTS via trigger
      return n
    }
    raw.prepare('DELETE FROM visits WHERE visited_at >= ?').run(since)
    // Pages whose every visit was in range disappear entirely.
    const gone = raw
      .prepare(
        `DELETE FROM history WHERE last_visit_at >= ?
         AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.history_id = history.id)`,
      )
      .run(since).changes
    // Survivors: recompute counters + frecency from the visits that remain.
    const rows = raw
      .prepare('SELECT id FROM history WHERE last_visit_at >= ?') // only rows that lost visits
      .all(since) as { id: number }[]
    const visitsOf = raw.prepare('SELECT visited_at, typed FROM visits WHERE history_id = ? ORDER BY visited_at DESC')
    const upd = raw.prepare(
      'UPDATE history SET visit_count = ?, typed_count = ?, last_visit_at = ?, frecency = ? WHERE id = ?',
    )
    for (const r of rows) {
      const vs = visitsOf.all(r.id) as { visited_at: number; typed: number }[]
      if (vs.length === 0) continue
      const total = vs.length
      const typed = vs.reduce((a, v) => a + (v.typed ? 1 : 0), 0)
      const sample = vs.slice(0, FRECENCY_SAMPLE_SIZE).map((v) => ({ at: v.visited_at, typed: v.typed === 1 }))
      upd.run(total, typed, vs[0]!.visited_at, frecencyScore(sample, now, total), r.id)
    }
    return gone
  })()
}

export function clearArchive(raw: Database, since: number | null): number {
  return since === null
    ? raw.prepare('DELETE FROM archived_tabs').run().changes
    : raw.prepare('DELETE FROM archived_tabs WHERE archived_at >= ?').run(since).changes
}

/**
 * Clear browsing data.
 *
 * Range honesty: history and archive honor hour/day/week/all exactly. Electron's
 * `clearStorageData` (cookies, localStorage, IndexedDB, service workers...) and `clearCache` have
 * NO time range, so when cookies/cache are selected they are cleared completely for ANY range
 * (the result's `*RangeHonored` flags are false in that case so the UI can say so).
 */
export async function clearBrowsingData(opts: ClearOptions, deps: ClearDeps): Promise<ClearResult> {
  const now = (deps.now ?? Date.now)()
  const since = rangeStart(opts.range, now)
  const result: ClearResult = {
    historyRemoved: 0,
    archiveRemoved: 0,
    cookiesRangeHonored: opts.range === 'all' || !opts.cookies,
    cacheRangeHonored: opts.range === 'all' || !opts.cache,
  }
  if (opts.history) result.historyRemoved = clearHistory(deps.db.raw, since, now)
  if (opts.archive) result.archiveRemoved = clearArchive(deps.db.raw, since)
  if (opts.cookies || opts.cache) {
    await Promise.all(
      deps.sessions().map(async (s) => {
        if (opts.cookies) {
          await s.clearStorageData() // all storage types, incl. cookies; no range support
          await s.clearAuthCache()
        }
        if (opts.cache) await s.clearCache()
      }),
    )
  }
  return result
}
