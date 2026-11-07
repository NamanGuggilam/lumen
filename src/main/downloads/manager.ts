import { randomUUID } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import {
  clearFinished,
  isActive,
  isPersistentPartition,
  removeEntry,
  settleStale,
  upsertEntry,
  type DownloadEntry,
  type DownloadsPayload,
  type DownloadState,
} from '../../shared/downloads'
import type { DownloadStore } from './repo'

/** The slice of Electron's DownloadItem the manager uses (a fake in tests). */
export interface ItemLike extends EventEmitter {
  getURL(): string
  getFilename(): string
  getSavePath(): string
  getReceivedBytes(): number
  getTotalBytes(): number
  getStartTime(): number
  getState(): DownloadState
  canResume(): boolean
  resume(): void
  cancel(): void
}

export interface ManagerDeps {
  /** Persistence for persistent partitions; null = memory only. */
  store: DownloadStore | null
  /** Re-download a URL inside a partition (session.downloadURL). */
  redownload: (url: string, partition: string) => void
  onChange: (payload: DownloadsPayload) => void
  /** Progress updates are coalesced to at most one push per this many ms. */
  throttleMs: number
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

export class DownloadManager {
  private items: DownloadEntry[]
  private readonly live = new Map<string, ItemLike>()
  private timer: unknown = null

  constructor(private readonly deps: ManagerDeps) {
    const loaded = (deps.store?.all() ?? []).map((e) => {
      const s = settleStale(e)
      if (s !== e) deps.store?.upsert(s)
      return s
    })
    this.items = loaded.sort((a, b) => b.startedAt - a.startedAt)
  }

  list(): DownloadEntry[] {
    return this.items
  }

  get(id: string): DownloadEntry | undefined {
    return this.items.find((x) => x.id === id)
  }

  /** Begin tracking a DownloadItem from `will-download`. Returns the entry id. */
  track(item: ItemLike, partition: string): string {
    const id = randomUUID()
    this.live.set(id, item)
    const snap = (): DownloadEntry => ({
      id,
      url: item.getURL(),
      filename: item.getSavePath() ? baseName(item.getSavePath()) : item.getFilename(),
      path: item.getSavePath(),
      state: item.getState(),
      receivedBytes: item.getReceivedBytes(),
      totalBytes: Math.max(0, item.getTotalBytes()),
      startedAt: Math.round(item.getStartTime() * 1000) || (this.deps.now ?? Date.now)(),
      partition,
      canResume: item.getState() === 'interrupted' && item.canResume(),
    })
    this.put(snap(), true)
    item.on('updated', (_e: unknown, state: string) => {
      if (state === 'interrupted') this.put(snap(), true)
      else this.put(snap(), false)
    })
    item.once('done', () => {
      this.live.delete(id)
      this.put(snap(), true)
    })
    return id
  }

  cancel(id: string): void {
    this.live.get(id)?.cancel()
  }

  /** Retry a cancelled/interrupted item: resume in place when possible, else download again. */
  retry(id: string): boolean {
    const e = this.get(id)
    if (!e || isActive(e)) return false
    const it = this.live.get(id)
    if (it && it.canResume()) {
      it.resume()
      return true
    }
    this.deps.redownload(e.url, e.partition)
    this.remove(id)
    return true
  }

  remove(id: string): void {
    this.live.get(id)?.cancel()
    this.live.delete(id)
    this.items = removeEntry(this.items, id)
    this.deps.store?.remove(id)
    this.flush()
  }

  /** Clear list: everything not still downloading. */
  clear(): void {
    const keep = clearFinished(this.items)
    for (const e of this.items) if (!keep.includes(e)) this.deps.store?.remove(e.id)
    this.items = keep
    this.flush()
  }

  /**
   * Private-Space downloads (non-persist partitions) live only while that partition still has a tab.
   * `openPartitions` = partitions that currently have at least one tab. Active ones are cancelled.
   */
  pruneVolatile(openPartitions: ReadonlySet<string>): void {
    const gone = this.items.filter((e) => !isPersistentPartition(e.partition) && !openPartitions.has(e.partition))
    if (gone.length === 0) return
    for (const e of gone) {
      const it = this.live.get(e.id)
      this.live.delete(e.id)
      it?.cancel()
      this.items = removeEntry(this.items, e.id)
    }
    this.flush()
  }

  private put(e: DownloadEntry, immediate: boolean): void {
    if (!this.items.some((x) => x.id === e.id) && !this.live.has(e.id)) return // removed meanwhile
    this.items = upsertEntry(this.items, e)
    if (immediate && isPersistentPartition(e.partition) && e.state !== 'progressing') this.deps.store?.upsert(e)
    else if (immediate && isPersistentPartition(e.partition) && !this.persisted.has(e.id)) {
      this.persisted.add(e.id)
      this.deps.store?.upsert(e)
    }
    if (immediate) this.flush()
    else this.schedule()
  }
  private readonly persisted = new Set<string>()

  private schedule(): void {
    if (this.timer !== null) return
    const set = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.timer = set(() => {
      this.timer = null
      this.deps.onChange({ items: this.items })
    }, this.deps.throttleMs)
  }

  private flush(): void {
    if (this.timer !== null) {
      ;(this.deps.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout)))(this.timer)
      this.timer = null
    }
    this.deps.onChange({ items: this.items })
  }
}

function baseName(p: string): string {
  return p.replace(/\\/g, '/').split('/').pop() || p
}
