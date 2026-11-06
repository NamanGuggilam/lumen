import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { ID, Toast, WindowSession } from '../shared/model'
import { mergeSettings, type DeepPartial, type Settings } from '../shared/settings'
import { openDatabase, type Db } from './db'
import {
  adjustForClosedTime,
  archiveTabs,
  BrowserModel,
  buildArchiveToast,
  selectTabsToArchive,
} from './model'

const ARCHIVE_CHECK_MS = 5 * 60_000
const HEARTBEAT_MS = 60_000

export interface CoreOptions {
  userDataDir: string
  /** URL for the first tab on first run (tests override via LUMEN_START_URL). */
  startUrl?: string
  /** Supplies ids of focused and audible tabs across windows, for archive exemptions. */
  liveInfo?: () => { activeTabIds: ID[]; audibleTabIds: ID[] }
}

/**
 * App-wide state shared by all windows: SQLite, the domain model, settings,
 * history, auto-archive and toasts. Main-process only; no views here.
 */
export class AppCore {
  readonly db: Db
  readonly model: BrowserModel
  settings: Settings
  session: WindowSession
  toasts: Toast[] = []
  private readonly listeners = new Set<() => void>()
  private persistQueued = false
  private timers: NodeJS.Timeout[] = []
  private settingsListeners = new Set<(s: Settings, prev: Settings) => void>()

  constructor(private readonly opts: CoreOptions) {
    this.db = openDatabase(join(opts.userDataDir, 'lumen.db'))
    this.settings = this.db.kv.getSettings()
    const now = Date.now()
    this.session = this.db.kv.getWindowSession() ?? {
      bounds: null,
      activeSpaceId: null,
      activeTabBySpace: {},
      sidebar: { width: this.settings.sidebar.width, collapsed: this.settings.sidebar.collapsed },
      lastSeenAt: now,
    }
    this.model = new BrowserModel(
      {
        spaces: this.db.spaces.all(),
        folders: this.db.folders.all(),
        tabs: this.db.tabs.all(),
        activeSpaceId: this.session.activeSpaceId ?? undefined,
        activeTabBySpace: this.session.activeTabBySpace,
      },
      { now: () => Date.now(), newId: () => randomUUID(), settings: () => this.settings },
    )
    this.model.onChange(() => {
      this.persistSoon()
      this.emit()
    })
  }

  /** First-run seeding + launch-time auto-archive. Call once before creating windows. */
  launch(): void {
    const firstRun = this.model.seedIfEmpty()
    if (firstRun) this.model.createTab({ url: this.opts.startUrl || this.settings.startup.homeUrl })

    // Auto-archive at launch, before any view exists, so stale tabs never load.
    const now = Date.now()
    const adjusted = adjustForClosedTime(this.model.tabs, {
      lastSeenAt: this.session.lastSeenAt,
      now,
      countClosedTime: this.settings.archive.countClosedTime,
    })
    this.model.applyLastFocused(adjusted)
    this.runArchive([this.model.activeTabId].filter((x): x is ID => !!x), [])
    this.purgeArchive()
    this.flush()

    this.timers.push(
      setInterval(() => {
        const info = this.opts.liveInfo?.() ?? { activeTabIds: [], audibleTabIds: [] }
        this.runArchive(info.activeTabIds, info.audibleTabIds)
      }, ARCHIVE_CHECK_MS),
      setInterval(() => this.heartbeat(), HEARTBEAT_MS),
      setInterval(() => this.purgeArchive(), 6 * 60 * 60_000),
    )
  }

  /** Archive eligible tabs now; shows the "N tabs archived · Restore" toast if any. */
  runArchive(activeTabIds: ID[], audibleTabIds: ID[]): ID[] {
    const ids = selectTabsToArchive({
      tabs: this.model.tabs,
      activeTabIds,
      audibleTabIds,
      now: Date.now(),
      archive: this.settings.archive,
    })
    if (ids.length === 0) return []
    const archived = archiveTabs(this.model, ids, 'auto')
    this.db.archived.add(archived)
    const toast = buildArchiveToast(archived)
    if (toast) this.pushToast(toast)
    this.flush()
    return ids
  }

  archiveNow(ids: ID[]): void {
    const archived = archiveTabs(this.model, ids, 'manual')
    this.db.archived.add(archived)
    this.flush()
  }

  restoreArchived(ids: ID[]): void {
    const wanted = new Set(ids)
    const rows = this.db.archived.list({ limit: 10_000 }).filter((a) => wanted.has(a.id))
    for (const a of rows) {
      if (!this.model.getSpace(a.spaceId)) continue
      this.model.restoreArchived(a)
    }
    this.db.archived.remove(rows.map((r) => r.id))
    this.toasts = this.toasts.filter((t) => !t.archivedIds.some((id) => wanted.has(id)))
    this.flush()
    this.emit()
  }

  private purgeArchive(): void {
    const days = this.settings.archive.keepDays
    if (days != null) this.db.archived.purgeOlderThan(Date.now() - days * 86_400_000)
  }

  pushToast(t: Toast): void {
    this.toasts = [...this.toasts.filter((x) => x.id !== t.id), t]
    this.emit()
  }

  dismissToast(id: string): void {
    this.toasts = this.toasts.filter((t) => t.id !== id)
    this.emit()
  }

  // ── history ───────────────────────────────────────────────────────────────

  recordVisit(url: string, title: string, typed: boolean): void {
    if (!/^https?:/i.test(url)) return
    this.db.history.recordVisit({ url, title, typed, at: Date.now() })
  }

  updateHistoryTitle(url: string, title: string): void {
    if (/^https?:/i.test(url) && title) this.db.history.updateTitle(url, title)
  }

  // ── settings / session ────────────────────────────────────────────────────

  setSettings(patch: DeepPartial<Settings>): void {
    const prev = this.settings
    this.settings = mergeSettings(prev, patch)
    this.db.kv.setSettings(this.settings)
    for (const l of this.settingsListeners) l(this.settings, prev)
    this.emit()
  }

  onSettings(l: (s: Settings, prev: Settings) => void): () => void {
    this.settingsListeners.add(l)
    return () => this.settingsListeners.delete(l)
  }

  updateSession(patch: Partial<WindowSession>): void {
    this.session = { ...this.session, ...patch }
    this.persistSoon()
  }

  private heartbeat(): void {
    this.session.lastSeenAt = Date.now()
    this.persistSoon()
  }

  // ── persistence ───────────────────────────────────────────────────────────

  persistSoon(): void {
    if (this.persistQueued) return
    this.persistQueued = true
    setImmediate(() => this.flush())
  }

  flush(): void {
    this.persistQueued = false
    if (this.model.hasPendingChanges()) this.db.tabs.applyChanges(this.model.drainChanges())
    this.db.kv.setWindowSession({
      ...this.session,
      activeSpaceId: this.model.activeSpaceId,
      activeTabBySpace: { ...this.model.activeTabBySpace },
    })
  }

  /** Clean shutdown: the focused tab was looked at until now; record when we closed. */
  shutdown(focusedTabIds: ID[]): void {
    const now = Date.now()
    this.model.applyLastFocused(focusedTabIds.filter((id) => this.model.getTab(id)).map((id) => ({ id, lastFocusedAt: now })))
    this.session.lastSeenAt = now
    this.flush()
    for (const t of this.timers) clearInterval(t)
    this.db.close()
  }

  // ── change notification ───────────────────────────────────────────────────

  onChange(l: () => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private emit(): void {
    for (const l of this.listeners) l()
  }
}
