import type { TrailStep } from '../../shared/trail'
import { parseRules } from '../../shared/smartFolders'
import type { Database, Statement } from 'better-sqlite3'
import type { Favorite } from '../../shared/favorites'
import { normalizeSpaceIcon } from '../../shared/spaceIcons'
import type { ArchivedTab, Folder, HistoryEntry, ID, Space, Tab, WindowSession } from '../../shared/model'
import { DEFAULT_SETTINGS, loadSettings, type Settings } from '../../shared/settings'
import { FRECENCY_SAMPLE_SIZE, frecencyScore } from '../../shared/frecency'

/** Cache prepared statements per repo, keyed by SQL text. */
class Stmts {
  private cache = new Map<string, Statement>()
  constructor(private db: Database) {}
  get(sql: string): Statement {
    let s = this.cache.get(sql)
    if (!s) {
      s = this.db.prepare(sql)
      this.cache.set(sql, s)
    }
    return s
  }
}

const bool = (n: unknown): boolean => n === 1
const num = (b: boolean): number => (b ? 1 : 0)

// ---------- Spaces ----------

interface SpaceRow {
  id: string
  name: string
  color: string
  icon: string | null
  sort_order: number
  created_at: number
  partition: string
  kind: string
  private: number
  profile_id: string | null
  profile_partition: string | null
}

export class SpacesRepo {
  private q: Stmts
  constructor(db: Database) {
    this.q = new Stmts(db)
  }

  all(): Space[] {
    // A non-private Space's effective partition is its profile's; spaces.partition is kept for history.
    const rows = this.q
      .get(
        `SELECT s.*, p.partition AS profile_partition FROM spaces s LEFT JOIN profiles p ON p.id = s.profile_id
         ORDER BY s.sort_order, s.created_at`,
      )
      .all() as SpaceRow[]
    return rows.map((r) => {
      const s: Space = {
        id: r.id,
        name: r.name,
        color: r.color,
        order: r.sort_order,
        createdAt: r.created_at,
        partition: r.private !== 1 && r.profile_partition ? r.profile_partition : r.partition,
      }
      if (r.profile_id && r.private !== 1 && r.profile_partition) s.profileId = r.profile_id
      const icon = normalizeSpaceIcon(r.icon) // legacy emoji values read back as no icon
      if (icon) s.icon = icon
      if (r.kind === 'inbox' || r.kind === 'quick') s.kind = r.kind
      if (r.private === 1) s.private = true
      return s
    })
  }

  upsert(s: Space): void {
    this.q
      .get(
        `INSERT INTO spaces (id, name, color, icon, sort_order, created_at, partition, kind, private, profile_id)
      VALUES (@id, @name, @color, @icon, @order, @createdAt, @partition, @kind, @private, @profileId)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, color=excluded.color, icon=excluded.icon,
        sort_order=excluded.sort_order, created_at=excluded.created_at,
        kind=excluded.kind, private=excluded.private, profile_id=excluded.profile_id`,
      )
      .run({
        id: s.id,
        name: s.name,
        color: s.color,
        icon: s.icon ?? null,
        order: s.order,
        createdAt: s.createdAt,
        partition: s.partition,
        kind: s.kind ?? 'normal',
        private: num(s.private === true),
        profileId: s.private ? null : (s.profileId ?? null),
      })
  }

  delete(id: ID): void {
    this.q.get('DELETE FROM spaces WHERE id = ?').run(id)
  }
}

// ---------- Folders ----------

interface FolderRow {
  id: string
  space_id: string
  name: string
  collapsed: number
  sort_order: number
  rules?: string | null
  grp?: number | null
  color?: string | null
}

export class FoldersRepo {
  private q: Stmts
  constructor(db: Database) {
    this.q = new Stmts(db)
  }

  all(): Folder[] {
    const rows = this.q.get('SELECT * FROM folders ORDER BY space_id, sort_order').all() as FolderRow[]
    return rows.map((r) => {
      const rules = parseStoredRules(r.rules)
      return {
        id: r.id,
        spaceId: r.space_id,
        name: r.name,
        collapsed: bool(r.collapsed),
        order: r.sort_order,
        ...(rules.length ? { rules } : {}),
        ...(r.grp ? { group: true } : {}),
        ...(typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? { color: r.color } : {}),
      }
    })
  }

  upsert(f: Folder): void {
    this.q
      .get(
        `INSERT INTO folders (id, space_id, name, collapsed, sort_order, rules, grp, color)
      VALUES (@id, @spaceId, @name, @collapsed, @order, @rules, @grp, @color)
      ON CONFLICT(id) DO UPDATE SET space_id=excluded.space_id, name=excluded.name,
        collapsed=excluded.collapsed, sort_order=excluded.sort_order, rules=excluded.rules, grp=excluded.grp, color=excluded.color`,
      )
      .run({ id: f.id, spaceId: f.spaceId, name: f.name, collapsed: num(f.collapsed), order: f.order, rules: f.rules?.length ? JSON.stringify(f.rules) : null, grp: num(!!f.group), color: f.color ?? null })
  }

  delete(id: ID): void {
    this.q.get('DELETE FROM folders WHERE id = ?').run(id)
  }
}

/** Stored smart-folder rules: a JSON array of strings, re-cleaned on read (never trust the file). */
function parseStoredRules(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    return Array.isArray(v) ? parseRules(v.filter((x): x is string => typeof x === 'string').join('\n')) : []
  } catch {
    return []
  }
}

// ---------- Tabs ----------

interface TabRow {
  id: string
  space_id: string
  folder_id: string | null
  url: string
  title: string
  favicon_url: string | null
  pinned: number
  pinned_url: string | null
  sort_order: number
  created_at: number
  last_focused_at: number
  zoom: number | null
  nav_history: string | null
  parent_id: string | null
  collapsed: number
  custom_title: string | null
  snoozed_until: number | null
  favorite_id: string | null
}

export interface ChangeBatch {
  upsert?: { spaces?: Space[]; folders?: Folder[]; tabs?: Tab[] }
  delete?: { spaces?: ID[]; folders?: ID[]; tabs?: ID[] }
}

export class TabsRepo {
  private q: Stmts
  constructor(
    private db: Database,
    private spaces: SpacesRepo,
    private folders: FoldersRepo,
  ) {
    this.q = new Stmts(db)
  }

  all(): Tab[] {
    const rows = this.q
      .get('SELECT * FROM tabs ORDER BY space_id, pinned DESC, parent_id, sort_order')
      .all() as TabRow[]
    return rows.map((r) => {
      const t: Tab = {
        id: r.id,
        spaceId: r.space_id,
        folderId: r.folder_id,
        parentId: r.parent_id,
        url: r.url,
        title: r.title,
        pinned: bool(r.pinned),
        order: r.sort_order,
        createdAt: r.created_at,
        lastFocusedAt: r.last_focused_at,
      }
      if (r.favicon_url !== null) t.faviconUrl = r.favicon_url
      if (r.pinned_url !== null) t.pinnedUrl = r.pinned_url
      if (r.zoom !== null) t.zoom = r.zoom
      if (r.collapsed === 1) t.collapsed = true
      if (r.custom_title !== null) t.customTitle = r.custom_title
      if (r.snoozed_until !== null) t.snoozedUntil = r.snoozed_until
      if (r.favorite_id !== null) t.favoriteId = r.favorite_id
      if (r.nav_history !== null) {
        try {
          t.navHistory = JSON.parse(r.nav_history)
        } catch {
          /* drop corrupt nav history */
        }
      }
      return t
    })
  }

  upsert(t: Tab): void {
    this.q
      .get(
        `INSERT INTO tabs (id, space_id, folder_id, url, title, favicon_url, pinned, pinned_url,
        sort_order, created_at, last_focused_at, zoom, nav_history, parent_id, collapsed, custom_title, snoozed_until, favorite_id)
      VALUES (@id, @spaceId, @folderId, @url, @title, @faviconUrl, @pinned, @pinnedUrl,
        @order, @createdAt, @lastFocusedAt, @zoom, @navHistory, @parentId, @collapsed, @customTitle, @snoozedUntil, @favoriteId)
      ON CONFLICT(id) DO UPDATE SET space_id=excluded.space_id, folder_id=excluded.folder_id, url=excluded.url,
        title=excluded.title, favicon_url=excluded.favicon_url, pinned=excluded.pinned,
        pinned_url=excluded.pinned_url, sort_order=excluded.sort_order, created_at=excluded.created_at,
        last_focused_at=excluded.last_focused_at, zoom=excluded.zoom, nav_history=excluded.nav_history,
        parent_id=excluded.parent_id, collapsed=excluded.collapsed, custom_title=excluded.custom_title, snoozed_until=excluded.snoozed_until, favorite_id=excluded.favorite_id`,
      )
      .run({
        id: t.id,
        spaceId: t.spaceId,
        folderId: t.folderId ?? null,
        url: t.url,
        title: t.title,
        faviconUrl: t.faviconUrl ?? null,
        pinned: num(t.pinned),
        pinnedUrl: t.pinnedUrl ?? null,
        order: t.order,
        createdAt: t.createdAt,
        lastFocusedAt: t.lastFocusedAt,
        zoom: t.zoom ?? null,
        navHistory: t.navHistory ? JSON.stringify(t.navHistory) : null,
        parentId: t.parentId ?? null,
        collapsed: num(t.collapsed === true),
        customTitle: t.customTitle ?? null,
        snoozedUntil: t.snoozedUntil ?? null,
        favoriteId: t.favoriteId ?? null,
      })
  }

  delete(id: ID): void {
    this.q.get('DELETE FROM tabs WHERE id = ?').run(id)
  }

  /**
   * Apply a batch in one transaction (rolled back wholesale on any error).
   * Upserts run spaces -> folders -> tabs, then deletes run tabs -> folders -> spaces,
   * so a tab pointing at a folder deleted in the same batch ends up with folder_id NULL.
   */
  applyChanges(batch: ChangeBatch): void {
    this.db.transaction(() => {
      for (const s of batch.upsert?.spaces ?? []) this.spaces.upsert(s)
      for (const f of batch.upsert?.folders ?? []) this.folders.upsert(f)
      for (const t of batch.upsert?.tabs ?? []) this.upsert(t)
      for (const id of batch.delete?.tabs ?? []) this.delete(id)
      for (const id of batch.delete?.folders ?? []) this.folders.delete(id)
      for (const id of batch.delete?.spaces ?? []) this.spaces.delete(id)
    })()
  }
}

// ---------- Archived tabs ----------

interface ArchivedRow {
  id: string
  space_id: string
  url: string
  title: string
  favicon_url: string | null
  archived_at: number
  reason: 'auto' | 'manual'
  parent_id: string | null
}

export class ArchivedRepo {
  private q: Stmts
  constructor(private db: Database) {
    this.q = new Stmts(db)
  }

  add(tabs: ArchivedTab[]): void {
    this.db.transaction(() => {
      const st = this.q.get(`INSERT INTO archived_tabs (id, space_id, url, title, favicon_url, archived_at, reason, parent_id)
        VALUES (@id, @spaceId, @url, @title, @faviconUrl, @archivedAt, @reason, @parentId)
        ON CONFLICT(id) DO UPDATE SET space_id=excluded.space_id, url=excluded.url, title=excluded.title,
          favicon_url=excluded.favicon_url, archived_at=excluded.archived_at, reason=excluded.reason, parent_id=excluded.parent_id`)
      for (const t of tabs) {
        st.run({
          id: t.id,
          spaceId: t.spaceId,
          url: t.url,
          title: t.title,
          faviconUrl: t.faviconUrl ?? null,
          archivedAt: t.archivedAt,
          reason: t.reason,
          parentId: t.parentId ?? null,
        })
      }
    })()
  }

  /** Newest first. */
  list({ limit = 100, offset = 0 }: { limit?: number; offset?: number } = {}): ArchivedTab[] {
    const rows = this.q
      .get('SELECT * FROM archived_tabs ORDER BY archived_at DESC, id LIMIT ? OFFSET ?')
      .all(limit, offset) as ArchivedRow[]
    return rows.map((r) => {
      const t: ArchivedTab = {
        id: r.id,
        spaceId: r.space_id,
        url: r.url,
        title: r.title,
        archivedAt: r.archived_at,
        reason: r.reason,
      }
      if (r.favicon_url !== null) t.faviconUrl = r.favicon_url
      if (r.parent_id !== null) t.parentId = r.parent_id
      return t
    })
  }

  remove(ids: ID[]): void {
    this.db.transaction(() => {
      const st = this.q.get('DELETE FROM archived_tabs WHERE id = ?')
      for (const id of ids) st.run(id)
    })()
  }

  /** Delete archived tabs with archivedAt < ts. Returns the number removed. */
  purgeOlderThan(ts: number): number {
    return this.q.get('DELETE FROM archived_tabs WHERE archived_at < ?').run(ts).changes
  }
}

// ---------- History ----------

interface HistoryRow {
  id: number
  url: string
  title: string
  visit_count: number
  typed_count: number
  last_visit_at: number
  frecency: number
}

const toEntry = (r: HistoryRow): HistoryEntry => ({
  id: r.id,
  url: r.url,
  title: r.title,
  visitCount: r.visit_count,
  typedCount: r.typed_count,
  lastVisitAt: r.last_visit_at,
  frecency: r.frecency,
})

/** Turn free text into a safe FTS5 MATCH expression: AND of quoted prefix tokens. */
export function toFtsQuery(query: string): string | null {
  const tokens = query.match(/[\p{L}\p{N}]+/gu)
  if (!tokens) return null
  return tokens.map((t) => `"${t}"*`).join(' ')
}

export class HistoryRepo {
  private q: Stmts
  constructor(private db: Database) {
    this.q = new Stmts(db)
  }

  recordVisit({ url, title, typed, at }: { url: string; title: string; typed: boolean; at: number }): HistoryEntry {
    return this.db.transaction(() => {
      this.q
        .get(
          `INSERT INTO history (url, title, visit_count, typed_count, last_visit_at)
        VALUES (@url, @title, 1, @typed, @at)
        ON CONFLICT(url) DO UPDATE SET
          title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE history.title END,
          visit_count = history.visit_count + 1,
          typed_count = history.typed_count + excluded.typed_count,
          last_visit_at = MAX(history.last_visit_at, excluded.last_visit_at)`,
        )
        .run({ url, title, typed: num(typed), at })
      const row = this.q.get('SELECT * FROM history WHERE url = ?').get(url) as HistoryRow
      this.q.get('INSERT INTO visits (history_id, visited_at, typed) VALUES (?, ?, ?)').run(row.id, at, num(typed))
      const recent = (
        this.q
          .get('SELECT visited_at, typed FROM visits WHERE history_id = ? ORDER BY visited_at DESC LIMIT ?')
          .all(row.id, FRECENCY_SAMPLE_SIZE) as { visited_at: number; typed: number }[]
      ).map((v) => ({ at: v.visited_at, typed: v.typed === 1 }))
      const frecency = frecencyScore(recent, at, row.visit_count)
      this.q.get('UPDATE history SET frecency = ? WHERE id = ?').run(frecency, row.id)
      return toEntry({ ...row, frecency })
    })()
  }

  updateTitle(url: string, title: string): void {
    this.q.get('UPDATE history SET title = ? WHERE url = ? AND title <> ?').run(title, url, title)
  }

  topByFrecency(limit: number): HistoryEntry[] {
    return (
      this.q
        .get('SELECT * FROM history ORDER BY frecency DESC, last_visit_at DESC LIMIT ?')
        .all(limit) as HistoryRow[]
    ).map(toEntry)
  }

  /** Most recently visited first (the right panel's History list). */
  recent(limit: number): HistoryEntry[] {
    return (this.q.get('SELECT * FROM history ORDER BY last_visit_at DESC LIMIT ?').all(limit) as HistoryRow[]).map(toEntry)
  }

  /** Prefix-matches every token against title/url; ranked by frecency. Never throws on odd input. */
  search(query: string, limit: number): HistoryEntry[] {
    const match = toFtsQuery(query)
    if (!match) return []
    return (
      this.q
        .get(
          `SELECT h.* FROM history_fts f JOIN history h ON h.id = f.rowid
      WHERE history_fts MATCH ? ORDER BY h.frecency DESC, h.last_visit_at DESC LIMIT ?`,
        )
        .all(match, limit) as HistoryRow[]
    ).map(toEntry)
  }

  delete(url: string): void {
    this.q.get('DELETE FROM history WHERE url = ?').run(url)
  }

  clear(): void {
    this.q.get('DELETE FROM history').run()
  }

  /**
   * Bulk import (Chrome). Idempotent: an existing URL keeps the larger counts and the later visit
   * instead of doubling them. Visits are stored only for rows that are new. Returns rows touched.
   */
  importMany(
    rows: { url: string; title: string; visitCount: number; typedCount: number; lastVisitAt: number; visits: { at: number; typed: boolean }[] }[],
    now: number,
  ): number {
    return this.db.transaction(() => {
      let n = 0
      const find = this.q.get('SELECT id FROM history WHERE url = ?')
      const upsert = this.q.get(
        `INSERT INTO history (url, title, visit_count, typed_count, last_visit_at, frecency)
        VALUES (@url, @title, @visits, @typed, @last, @frecency)
        ON CONFLICT(url) DO UPDATE SET
          title = CASE WHEN history.title = '' THEN excluded.title ELSE history.title END,
          visit_count = MAX(history.visit_count, excluded.visit_count),
          typed_count = MAX(history.typed_count, excluded.typed_count),
          last_visit_at = MAX(history.last_visit_at, excluded.last_visit_at),
          frecency = MAX(history.frecency, excluded.frecency)`,
      )
      const addVisit = this.q.get('INSERT INTO visits (history_id, visited_at, typed) VALUES (?, ?, ?)')
      for (const r of rows) {
        const existed = find.get(r.url) !== undefined
        const frecency = frecencyScore(r.visits, now, r.visitCount)
        upsert.run({ url: r.url, title: r.title, visits: r.visitCount, typed: r.typedCount, last: r.lastVisitAt, frecency })
        if (!existed) {
          const id = (find.get(r.url) as { id: number }).id
          for (const v of r.visits) addVisit.run(id, v.at, num(v.typed))
        }
        n++
      }
      return n
    })()
  }
}

// ---------- Bookmarks ----------

export interface BookmarkRow {
  id: string
  parentId: string | null
  kind: 'url' | 'folder'
  title: string
  url: string | null
  order: number
  addedAt: number
  source: string
}

interface BookmarkDbRow {
  id: string
  parent_id: string | null
  kind: 'url' | 'folder'
  title: string
  url: string | null
  sort_order: number
  added_at: number
  source: string
}

export class BookmarksRepo {
  private q: Stmts
  constructor(private db: Database) {
    this.q = new Stmts(db)
  }

  all(): BookmarkRow[] {
    return (this.q.get('SELECT * FROM bookmarks ORDER BY parent_id, sort_order, added_at').all() as BookmarkDbRow[]).map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      kind: r.kind,
      title: r.title,
      url: r.url,
      order: r.sort_order,
      addedAt: r.added_at,
      source: r.source,
    }))
  }

  count(): { bookmarks: number; folders: number } {
    const rows = this.q.get('SELECT kind, COUNT(*) AS n FROM bookmarks GROUP BY kind').all() as { kind: string; n: number }[]
    const get = (k: string) => rows.find((r) => r.kind === k)?.n ?? 0
    return { bookmarks: get('url'), folders: get('folder') }
  }

  /** Insert or refresh rows by id (re-importing the same Chrome profile does not duplicate). */
  upsertMany(rows: BookmarkRow[]): void {
    const stmt = this.q.get(
      `INSERT INTO bookmarks (id, parent_id, kind, title, url, sort_order, added_at, source)
      VALUES (@id, @parentId, @kind, @title, @url, @order, @addedAt, @source)
      ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id, kind=excluded.kind, title=excluded.title,
        url=excluded.url, sort_order=excluded.sort_order, added_at=excluded.added_at, source=excluded.source`,
    )
    this.db.transaction(() => {
      for (const r of rows) stmt.run(r)
    })()
  }

  clear(): void {
    this.q.get('DELETE FROM bookmarks').run()
  }
}

// ---------- KV ----------

export class KvRepo {
  private q: Stmts
  constructor(db: Database) {
    this.q = new Stmts(db)
  }

  getRaw(key: string): unknown {
    const row = this.q.get('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined
    if (!row) return undefined
    try {
      return JSON.parse(row.value)
    } catch {
      return undefined
    }
  }

  setRaw(key: string, value: unknown): void {
    this.q
      .get('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  /** Always valid: missing/corrupt/old data is migrated or repaired by loadSettings. */
  getSettings(): Settings {
    const raw = this.getRaw('settings')
    return raw === undefined ? structuredClone(DEFAULT_SETTINGS) : loadSettings(raw)
  }

  setSettings(s: Settings): void {
    this.setRaw('settings', s)
  }

  getWindowSession(): WindowSession | null {
    const raw = this.getRaw('window_session')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as WindowSession) : null
  }

  setWindowSession(ws: WindowSession): void {
    this.setRaw('window_session', ws)
  }

  /** The Done/closed stack (oldest first). Missing/corrupt -> []. */
  getClosedStack(): Tab[] {
    const raw = this.getRaw('closed_stack')
    return Array.isArray(raw) ? (raw as Tab[]).filter((t) => t && typeof t === 'object' && typeof t.id === 'string') : []
  }

  setClosedStack(tabs: Tab[]): void {
    this.setRaw('closed_stack', tabs.slice(-25))
  }
}

// ---------- Favorites ----------

interface FavoriteRow {
  id: string
  profile_id: string
  url: string
  title: string
  favicon_url: string | null
  sort_order: number
}

export class FavoritesDbRepo {
  private q: Stmts
  constructor(db: Database) {
    this.q = new Stmts(db)
  }
  all(): Favorite[] {
    const rows = this.q.get('SELECT * FROM favorites ORDER BY profile_id, sort_order').all() as FavoriteRow[]
    return rows.map((r) => {
      const f: Favorite = { id: r.id, profileId: r.profile_id, url: r.url, title: r.title, order: r.sort_order }
      if (r.favicon_url !== null) f.faviconUrl = r.favicon_url
      return f
    })
  }
  upsert(f: Favorite): void {
    this.q
      .get(
        `INSERT INTO favorites (id, profile_id, url, title, favicon_url, sort_order) VALUES (@id, @profileId, @url, @title, @faviconUrl, @order)
         ON CONFLICT(id) DO UPDATE SET profile_id=excluded.profile_id, url=excluded.url, title=excluded.title,
           favicon_url=excluded.favicon_url, sort_order=excluded.sort_order`,
      )
      .run({ id: f.id, profileId: f.profileId, url: f.url, title: f.title, faviconUrl: f.faviconUrl ?? null, order: f.order })
  }
  delete(id: string): void {
    this.q.get('DELETE FROM favorites WHERE id = ?').run(id)
  }
}

interface TrailRow {
  id: number
  tab_id: string
  space_id: string
  url: string
  title: string
  at: number
  from_id: number | null
  via: string
}
const trailStep = (r: TrailRow): TrailStep => ({ id: r.id, tabId: r.tab_id, spaceId: r.space_id, url: r.url, title: r.title, at: r.at, fromId: r.from_id, via: r.via === 'link' || r.via === 'tab' ? r.via : 'start' })

/** The trail (shared/trail.ts): one row per page landed on. */
export class TrailRepo {
  private q: Stmts
  constructor(db: Database) {
    this.q = new Stmts(db)
  }
  add(s: Omit<TrailStep, 'id'>): number {
    return Number(this.q.get('INSERT INTO trail (tab_id, space_id, url, title, at, from_id, via) VALUES (?, ?, ?, ?, ?, ?, ?)').run(s.tabId, s.spaceId, s.url, s.title, s.at, s.fromId, s.via).lastInsertRowid)
  }
  /** The newest step of a tab (to carry on from after a relaunch). */
  lastOfTab(tabId: string): TrailStep | undefined {
    const r = this.q.get('SELECT * FROM trail WHERE tab_id = ? ORDER BY id DESC LIMIT 1').get(tabId) as TrailRow | undefined
    return r && trailStep(r)
  }
  get(id: number): TrailStep | undefined {
    const r = this.q.get('SELECT * FROM trail WHERE id = ?').get(id) as TrailRow | undefined
    return r && trailStep(r)
  }
  setTitle(id: number, title: string): void {
    this.q.get('UPDATE trail SET title = ? WHERE id = ?').run(title, id)
  }
  between(start: number, end: number): TrailStep[] {
    return (this.q.get('SELECT * FROM trail WHERE at >= ? AND at < ? ORDER BY at, id').all(start, end) as TrailRow[]).map(trailStep)
  }
  /** Local days that have steps, newest first. */
  days(): { day: string; steps: number }[] {
    return this.q.get("SELECT strftime('%Y-%m-%d', at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS steps FROM trail GROUP BY day ORDER BY day DESC").all() as { day: string; steps: number }[]
  }
  deleteBetween(start: number, end: number): void {
    this.q.get('DELETE FROM trail WHERE at >= ? AND at < ?').run(start, end)
  }
  /** Delete steps from `since` on (null = everything). */
  deleteSince(since: number | null): void {
    if (since === null) this.q.get('DELETE FROM trail').run()
    else this.q.get('DELETE FROM trail WHERE at >= ?').run(since)
  }
}
