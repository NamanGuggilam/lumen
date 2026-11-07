import type { Database } from 'better-sqlite3'
import type { DownloadEntry, DownloadState } from '../../shared/downloads'

/** Persistence seam for the download manager (SQLite in the app, a fake in tests). */
export interface DownloadStore {
  all(): DownloadEntry[]
  upsert(e: DownloadEntry): void
  remove(id: string): void
  clear(): void
}

interface Row {
  id: string
  url: string
  filename: string
  path: string
  state: string
  received_bytes: number
  total_bytes: number
  started_at: number
  partition: string
}

export class DownloadsRepo implements DownloadStore {
  constructor(private readonly db: Database) {}

  all(): DownloadEntry[] {
    const rows = this.db.prepare('SELECT * FROM downloads ORDER BY started_at DESC').all() as Row[]
    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      filename: r.filename,
      path: r.path,
      state: r.state as DownloadState,
      receivedBytes: r.received_bytes,
      totalBytes: r.total_bytes,
      startedAt: r.started_at,
      partition: r.partition,
    }))
  }

  upsert(e: DownloadEntry): void {
    this.db
      .prepare(
        `INSERT INTO downloads (id, url, filename, path, state, received_bytes, total_bytes, started_at, partition)
         VALUES (@id, @url, @filename, @path, @state, @receivedBytes, @totalBytes, @startedAt, @partition)
         ON CONFLICT(id) DO UPDATE SET filename=excluded.filename, path=excluded.path, state=excluded.state,
           received_bytes=excluded.received_bytes, total_bytes=excluded.total_bytes`,
      )
      .run({ ...e })
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM downloads WHERE id = ?').run(id)
  }

  clear(): void {
    this.db.exec('DELETE FROM downloads')
  }
}
