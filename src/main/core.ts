import { zenBlocks, zenTaskAllows, zenTaskPlan } from '../shared/zen'
import { CLIPPINGS_KEY, MAX_CLIPPINGS, sanitizeClippings, type Clipping } from '../shared/clippings'
import { CalendarSpaces } from './calendar/calendarSpaces'
import { sanitizeTrailSaved, TRAIL_SAVED_KEY, trailDayOf, trailDayRange, trailOrigin, type TrailDay, type TrailStep } from '../shared/trail'
import { sanitizeScenes, SCENES_KEY, type Scene } from '../shared/scenes'
import { likePattern, MY_NOTES_LIMIT, NOTE_MAX_CHARS, NOTES_RECENT_LIMIT, noteKey, type MyNote, type PageNote } from '../shared/notes'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { ArchivedTab, ID, Toast, WindowSession } from '../shared/model'
import { DEFAULT_SETTINGS, loadSettings, mergeSettings, searchTemplate, type DeepPartial, type Settings } from '../shared/settings'
import { defaultThemePatch, parseTheme, themeFromSettings, themeToPatch } from '../shared/theme'
import { openDatabase, type Db } from './db'
import { PERSONAL_PROFILE_ID } from '../shared/profiles'
import { buildSpaceDeletedToast, SPACE_DELETED_TOAST_PREFIX, undoableSpaceId, UndoWindow } from '../shared/spaceUndo'
import { migrateToProfiles } from './profiles/migrate'
import { ProfileStore } from './profiles/store'
import {
  archiveTabs,
  BrowserModel,
  buildArchiveToast,
  ModelError,
  type SpaceBackup,
} from './model'
import { FavoritesStore } from './model/favorites'
import { FOLDER_SUGGEST_TOAST_PREFIX, folderSuggestions, folderSuggestionText, isLooseTab, nextFolderSuggestion, siteOf, suggestionKey } from '../shared/smartFolders'
import { addReadLater, READ_LATER_KEY, removeReadLater, sanitizeReadLater, type ReadLaterItem } from '../shared/readLater'
import { favoriteAway, homeDomain, type Favorite } from '../shared/favorites'
import { memoryCipher } from './passwords/cipher'
import { PasswordStore, type PasswordCipher } from './passwords/store'
import { PrivateArchive, purgeStoredPrivate, scrubChanges, scrubSession, scrubTabs } from './privacy/privateSpaces'
import { buildWakeToast, SnoozeScheduler } from './snooze/scheduler'

const HEARTBEAT_MS = 60_000

export interface CoreOptions {
  userDataDir: string
  /** URL for the first tab on first run (tests override via LUMEN_START_URL). */
  startUrl?: string
  /** Encrypts saved passwords (safeStorage in the app; an in-memory key in tests). Default: in-memory. */
  passwordCipher?: PasswordCipher
  /** Path of the `lumen-calendar` helper (calendar Spaces). Absent: the calendar is unavailable. */
  calendarHelperPath?: string
  /** Zen from the browser: writes the shared state file and tells the rest of the Mac. Absent in tests: Zen then lives in memory only. */
  publishZen?: (on: boolean) => void
  /** Zen: append one line to the shared log of pulls turned back (absent in tests). */
  logZenPull?: (what: string, now: number) => void
}

/**
 * App-wide state shared by all windows: SQLite, the domain model, settings,
 * history, the Archive and toasts. Main-process only; no views here.
 */
/** kv: Space + site pairs whose folder offer was answered "Not now". */
const FOLDER_SUGGEST_DECLINED_KEY = 'folder_suggest_declined'
const FOLDER_SUGGEST_DECLINED_MAX = 500

export class AppCore {
  readonly db: Db
  readonly model: BrowserModel
  readonly profiles: ProfileStore
  /** Built-in passwords (encrypted at rest). */
  private _passwords: PasswordStore | null = null
  get passwords(): PasswordStore {
    return (this._passwords ??= new PasswordStore(this.db.raw, this.opts.passwordCipher ?? memoryCipher()))
  }
  /** Arc-style Favorites, one list per profile. */
  readonly favorites: FavoritesStore
  settings: Settings
  session: WindowSession
  toasts: Toast[] = []
  private readonly listeners = new Set<() => void>()
  private persistQueued = false
  private timers: NodeJS.Timeout[] = []
  /** Phase 4: wakes snoozed tabs (checks on launch and every 30s). */
  private snoozer: SnoozeScheduler | null = null
  private settingsListeners = new Set<(s: Settings, prev: Settings) => void>()
  /** Soft-deleted Spaces waiting for "Undo" (their toast is showing). */
  private readonly spaceTrash = new UndoWindow<{ backup: SpaceBackup; archived: ArchivedTab[] }>(() => Date.now())

  constructor(private readonly opts: CoreOptions) {
    this.db = openDatabase(join(opts.userDataDir, 'lumen.db'))
    // Profiles (Phase 7): one-time Space -> profile mapping, before any Space session exists. Never touches partition data.
    const mapped = migrateToProfiles(this.db.raw, opts.userDataDir, () => randomUUID())
    if (mapped) console.log(`[profiles] ${mapped}`)
    purgeStoredPrivate(this.db.raw) // private Spaces never survive a restart (and older builds stored them)
    this.settings = this.db.kv.getSettings()
    const now = Date.now()
    this.session = this.db.kv.getWindowSession() ?? {
      bounds: null,
      activeSpaceId: null,
      activeTabBySpace: {},
      sidebar: { width: this.settings.sidebar.width, collapsed: this.settings.sidebar.collapsed },
      lastSeenAt: now,
    }
    this.profiles = new ProfileStore(this.db.raw, {
      newId: () => randomUUID(),
      now: () => Date.now(),
      usage: (id) => this.model.profileUsage(id),
    })
    this.model = new BrowserModel(
      {
        spaces: this.db.spaces.all(),
        tabs: this.db.tabs.all(),
        folders: this.db.folders.all(),
        closedStack: this.db.kv.getClosedStack(),
        activeSpaceId: this.session.activeSpaceId ?? undefined,
        activeTabBySpace: this.session.activeTabBySpace,
      },
      {
        now: () => Date.now(),
        newId: () => randomUUID(),
        settings: () => this.settings,
        profiles: { partitionOf: (id) => this.profiles.partitionOf(id), defaultId: PERSONAL_PROFILE_ID },
      },
    )
    this.favorites = new FavoritesStore(this.db.favorites, () => randomUUID())
    this.favorites.onChange(() => this.emit())
    // A favorite's tab whose favorite is gone (e.g. a restored Space) becomes an ordinary tab again.
    for (const t of this.model.tabs) if (t.favoriteId && !this.favorites.get(t.favoriteId)) this.model.releaseFavoriteTab(t.id)
    this.profiles.onChange(() => this.emit())
    this.model.onChange(() => {
      this.settleZenTab() // task Zen: a Space switch must not land you on a parked tab
      this.syncFavoriteMeta()
      this.persistSoon()
      this.checkFolderSuggestion()
      this.emit()
    })
  }

  /** First-run seeding. Call once before creating windows. */
  launch(): void {
    const firstRun = this.model.seedIfEmpty()
    this.model.ensureInbox()
    this.model.clearQuick() // Quick Search never survives a restart
    if (firstRun) this.model.createTab({ url: this.opts.startUrl || this.settings.startup.homeUrl })

    // tabs.restoreOnLaunch off: start fresh. Open tabs go to the Archive (restorable); Locked tabs stay.
    if (!firstRun && !this.settings.tabs.restoreOnLaunch) this.startFresh()
    this.purgeArchive()
    this.flush()

    // Phase 4: wake snoozed tabs (also those that expired while the app was closed).
    this.snoozer = new SnoozeScheduler({
      due: (t) => this.model.dueSnoozed(t),
      onDue: (ids) => this.wakeSnoozed(ids),
    })
    this.snoozer.start()

    // The retention setting applies now, not at the next purge.
    this.onSettings((next, prev) => {
      if (next.archive.keepDays !== prev.archive.keepDays) this.purgeArchive()
    })

    // Tabs that were already open are not a reason to suggest a folder: only growth from here on is.
    this.suggestPrimed = true
    for (const s of this.model.spaces) nextFolderSuggestion(s.id, folderSuggestions(this.model.openTabs, this.model.folders, s.id, this.declinedSuggestions()), this.suggestSeen, true)

    this.timers.push(
      setInterval(() => this.heartbeat(), HEARTBEAT_MS),
      setInterval(() => this.purgeArchive(), 6 * 60 * 60_000),
      // Backstop for Space-delete toasts nobody dismissed.
      setInterval(() => {
        for (const id of this.spaceTrash.expired()) this.dismissToast(`${SPACE_DELETED_TOAST_PREFIX}${id}`)
      }, 5_000),
    )
  }

  // ── Favorites ─────────────────────────────────────────────────────────────

  /** Profile whose Favorites a Space shows; null for private and Quick Search Spaces (no favorites there). */
  favoriteProfileOf(spaceId: ID): string | null {
    const s = this.model.getSpace(spaceId)
    if (!s || s.private || s.kind === 'quick') return null
    return s.profileId ?? PERSONAL_PROFILE_ID
  }

  /**
   * Add a favorite from an open tab (the tab becomes the favorite's tab, leaving the Tabs list) or from a URL.
   * Returns null (nothing changes) for private Spaces, non-web pages and snoozed tabs.
   */
  addFavorite(input: { tabId?: ID; url?: string; title?: string; index?: number }): Favorite | null {
    const m = this.model
    const tab = input.tabId ? m.getTab(input.tabId) : undefined
    if (input.tabId && !tab) return null
    const profileId = this.favoriteProfileOf(tab?.spaceId ?? m.activeSpaceId ?? '')
    const url = tab ? (tab.pinnedUrl ?? tab.url) : input.url
    if (!profileId || !url) return null
    if (tab?.favoriteId) return this.favorites.get(tab.favoriteId) ?? null
    let fav: Favorite
    try {
      fav = this.favorites.add(profileId, { url, title: tab ? (tab.customTitle ?? tab.title) : input.title, ...(tab?.faviconUrl ? { faviconUrl: tab.faviconUrl } : {}) }, input.index)
    } catch {
      return null
    }
    if (tab && !m.favoriteTab(fav.id)) {
      try {
        m.adoptAsFavorite(tab.id, fav.id)
      } catch {
        /* a snoozed tab: the favorite exists, the tab stays as it is */
      }
    }
    this.flush()
    return fav
  }

  /** Remove a favorite; its tab (if open) becomes an ordinary tab at the top of its Space. */
  removeFavorite(id: string): void {
    const tab = this.model.favoriteTab(id)
    if (tab) this.model.releaseFavoriteTab(tab.id)
    this.favorites.remove(id)
    this.flush()
  }

  /**
   * Click on a tile. Its tab, if open anywhere in the profile, moves into the CURRENT Space and is focused
   * (a favorite is one tab, shared by every Space of the profile, so it follows you); else a new tab opens
   * its home URL in the current Space. Returns the tab id and whether it was just created.
   */
  openFavorite(id: string): { tabId: ID; created: boolean } | null {
    const fav = this.favorites.get(id)
    const m = this.model
    const spaceId = m.activeSpaceId
    if (!fav || !spaceId || this.favoriteProfileOf(spaceId) !== fav.profileId) return null
    const existing = m.favoriteTab(id)
    if (existing) {
      if (existing.spaceId !== spaceId) m.moveFavoriteTabToSpace(existing.id, spaceId)
      m.activateTab(existing.id)
      return { tabId: existing.id, created: false }
    }
    const tab = m.createFavoriteTab({ spaceId, url: fav.url, favoriteId: id })
    return { tabId: tab.id, created: true }
  }

  /** "Back to <domain>": the favorite's tab returns to the home URL. The caller loads it. */
  resetFavorite(id: string): { tabId: ID; url: string } | null {
    const fav = this.favorites.get(id)
    const tab = fav ? this.model.favoriteTab(id) : undefined
    if (!fav || !tab) return null
    this.model.updateTabMeta(tab.id, { url: fav.url })
    return { tabId: tab.id, url: fav.url }
  }

  /** Keep a tile's title and favicon fresh from its tab while that tab sits at the home URL. */
  private syncFavoriteMeta(): void {
    for (const t of this.model.tabs) {
      if (!t.favoriteId) continue
      const fav = this.favorites.get(t.favoriteId)
      if (!fav || favoriteAway(fav.url, t.url)) continue
      const title = t.customTitle ?? t.title
      this.favorites.updateMeta(fav.id, { ...(title && title !== t.url ? { title } : {}), ...(t.faviconUrl ? { faviconUrl: t.faviconUrl } : {}) })
    }
  }

  /** Tooltip / menu text for a favorite's "Back to" entry. */
  static backLabel(fav: Pick<Favorite, 'url'>): string {
    return `Back to ${homeDomain(fav.url)}`
  }

  /** Archive every open, unlocked tab and leave a single start-page tab (tabs.restoreOnLaunch = false). */
  private startFresh(): void {
    const ids = this.model.openTabs.filter((t) => !t.pinned && !t.favoriteId).map((t) => t.id)
    if (ids.length) this.storeArchived(archiveTabs(this.model, ids, 'manual'))
    if (this.model.openTabs.length === 0) this.model.createTab({ url: this.opts.startUrl || this.settings.startup.homeUrl })
  }

  /** Snooze a tab until `until` (epoch ms). Throws ModelError('locked') for locked tabs. Returns the newly active tab, if it changed. */
  snoozeTab(id: ID, until: number): ID | null {
    const next = this.model.snoozeTab(id, until)
    this.flush()
    return next
  }

  /** Wake a snoozed tab now (top of its Space); optionally activate it. */
  unsnoozeTab(id: ID, activate = false): void {
    this.model.unsnoozeTab(id, { activate })
    this.flush()
  }

  /** Snoozed tabs for the Archive popover (`snoozed:list`), soonest first. */
  listSnoozed() {
    return this.model.snoozedTabs.map((t) => ({
      id: t.id,
      title: t.customTitle ?? t.title,
      url: t.url,
      ...(t.faviconUrl !== undefined ? { faviconUrl: t.faviconUrl } : {}),
      spaceId: t.spaceId,
      snoozedUntil: t.snoozedUntil!,
    }))
  }

  /** Unsnooze a due batch and push ONE toast ("“Title” is back" / "3 snoozed tabs are back"). */
  private wakeSnoozed(ids: ID[]): void {
    const titles: string[] = []
    for (const id of ids) {
      const t = this.model.getTab(id)
      if (!t) continue
      titles.push(t.customTitle ?? t.title)
      this.model.unsnoozeTab(id)
    }
    this.flush()
    const toast = buildWakeToast(ids, titles, Date.now())
    if (toast) this.pushToast(toast)
  }

  /**
   * Most recent dismissals, newest last, so ⌘⇧T brings back whatever went away last:
   * a Done tab (from the Archive) or a closed one (from the model's closed stack).
   */
  private dismissed: { kind: 'done' | 'closed'; id: ID }[] = []

  archiveNow(ids: ID[]): ArchivedTab[] {
    const archived = archiveTabs(this.model, ids, 'manual')
    this.storeArchived(archived)
    for (const a of archived) this.dismissed.push({ kind: 'done', id: a.id })
    this.dismissed = this.dismissed.slice(-25)
    this.flush()
    return archived
  }

  /** Private Spaces keep their Done list in memory only; everything else goes to SQLite. */
  private readonly privateArchive = new PrivateArchive()
  private storeArchived(archived: ArchivedTab[]): void {
    const priv = this.privateSpaceIds()
    this.privateArchive.add(archived.filter((a) => priv.has(a.spaceId)))
    this.db.archived.add(archived.filter((a) => !priv.has(a.spaceId)))
  }

  privateSpaceIds(): Set<ID> {
    return new Set(this.model.spaces.filter((s) => s.private).map((s) => s.id))
  }

  isPrivateTab(id: ID): boolean {
    const t = this.model.getTab(id)
    return !!t && !!this.model.getSpace(t.spaceId)?.private
  }

  private privateRemovedListeners = new Set<(partition: string) => void>()
  /** A private Space was deleted: the caller wipes its in-memory partition. */
  onPrivateSpaceRemoved(l: (partition: string) => void): void {
    this.privateRemovedListeners.add(l)
  }

  /**
   * Delete a Space. A private one is gone at once (its in-memory Done list and partition data are wiped).
   * Any other Space is a soft delete: "Space deleted · Undo" toast, `restoreSpace` brings it back with its
   * tabs, folders, order and Done list until the toast is dismissed (then it is purged for good).
   */
  deleteSpace(id: ID): { tabIds: ID[] } {
    const space = this.model.getSpace(id)
    const archived = space && !space.private ? this.db.archived.list({ limit: 100_000 }).filter((a) => a.spaceId === id) : []
    const r = this.model.deleteSpace(id)
    if (space?.private) {
      this.privateArchive.dropSpace(id)
      this.dismissed = this.dismissed.filter((d) => !r.tabIds.includes(d.id))
      for (const l of this.privateRemovedListeners) l(space.partition)
    } else {
      this.spaceTrash.add(id, { backup: r.backup, archived })
      this.pushToast(buildSpaceDeletedToast(id))
    }
    this.flush()
    return { tabIds: r.tabIds }
  }

  /**
   * Incognito for an existing Space (Space settings). Turning it on moves the Space to an in-memory session and
   * stops persisting it; turning it off returns it to its profile and persists it again. The profile's own
   * partition is never touched; only the in-memory one is dropped when private ends.
   */
  setSpacePrivate(id: ID, on: boolean): void {
    const space = this.model.getSpace(id)
    const oldPartition = space?.partition
    if (!this.model.setSpacePrivate(id, on)) return
    if (!on) {
      this.privateArchive.dropSpace(id)
      if (oldPartition) for (const l of this.privateRemovedListeners) l(oldPartition)
    }
    this.flush()
  }

  /** Undo a Space delete while its toast is showing. Throws ModelError('space_not_found') once purged. */
  restoreSpace(id: ID): void {
    const entry = this.spaceTrash.take(id)
    if (!entry) throw new ModelError('space_not_found', 'That Space can no longer be restored')
    this.model.restoreSpace(entry.backup)
    this.flush() // the Space row must exist again before its Done list comes back
    if (entry.archived.length) this.db.archived.add(entry.archived)
    this.dismissToast(`${SPACE_DELETED_TOAST_PREFIX}${id}`)
  }

  /** ⌘Z from Lumen's own UI: restore the newest deleted Space whose toast is still showing. */
  undoLastSpaceDelete(): boolean {
    const id = undoableSpaceId(this.toasts)
    if (!id || !this.spaceTrash.has(id)) return false
    this.restoreSpace(id)
    return true
  }

  /** Discard a tab (not archived). Throws ModelError('locked') for locked tabs. */
  closeNow(id: ID): void {
    this.model.closeTab(id)
    this.dismissed.push({ kind: 'closed', id })
    this.dismissed = this.dismissed.slice(-25)
  }

  /** ⌘⇧T: undo the latest Done or close. Falls back to the persisted closed stack after a restart. */
  reopenLast(): void {
    const last = this.dismissed.pop()
    if (last?.kind === 'done') return this.restoreArchived([last.id])
    this.model.reopenClosedTab()
  }

  /** Archive search for the sidebar's Archive popover: newest first, filtered by title/URL. */
  listArchive(query?: string): ArchivedTab[] {
    const q = query?.trim().toLowerCase()
    const rows = [...this.privateArchive.list(), ...this.db.archived.list({ limit: q ? 2000 : 200 })].sort((a, b) => b.archivedAt - a.archivedAt)
    return (q ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.url.toLowerCase().includes(q)) : rows).slice(0, 200)
  }

  /** Links opened from other apps land in the Inbox. */
  openExternal(url: string): void {
    const inbox = this.model.ensureInbox()
    this.model.createTab({ spaceId: inbox.id, url })
  }

  restoreArchived(ids: ID[]): void {
    const wanted = new Set(ids)
    const rows = [...this.privateArchive.take(ids), ...this.db.archived.list({ limit: 10_000 }).filter((a) => wanted.has(a.id))]
    for (const a of rows) {
      if (!this.model.getSpace(a.spaceId)) continue
      this.model.restoreArchived(a) // a.parentId (if any) puts it back as the last child of its old parent
    }
    this.db.archived.remove(rows.map((r) => r.id)) // private rows were never in SQLite; removing is a no-op
    this.toasts = this.toasts.filter((t) => !t.archivedIds.some((id) => wanted.has(id)))
    this.flush()
    this.emit()
  }

  private purgeArchive(): void {
    const days = this.settings.archive.keepDays
    if (days != null) this.db.archived.purgeOlderThan(Date.now() - days * 86_400_000)
  }

  // ── Smart folder suggestions ──────────────────────────────────────────────

  private suggestPrimed = false
  /** Loose-tab count per Space + site at the last look (see nextFolderSuggestion). */
  private readonly suggestSeen = new Map<string, number>()
  private _declined: Set<string> | null = null

  private declinedSuggestions(): Set<string> {
    if (!this._declined) {
      const raw = this.db.kv.getRaw(FOLDER_SUGGEST_DECLINED_KEY)
      this._declined = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
    }
    return this._declined
  }

  /**
   * After every model change: offer a smart folder when a site in the current Space has just reached three or more
   * loose tabs. One offer at a time; an offer whose tabs are gone is withdrawn. Never in a private Space.
   */
  private checkFolderSuggestion(): void {
    if (!this.suggestPrimed) return
    const spaceId = this.model.activeSpaceId
    const shown = this.toasts.find((t) => t.kind === 'folderSuggest')
    const on = !!spaceId && this.settings.sidebar.suggestFolders && !this.privateSpaceIds().has(spaceId)
    const list = on ? folderSuggestions(this.model.openTabs, this.model.folders, spaceId, this.declinedSuggestions()) : []
    const next = on ? nextFolderSuggestion(spaceId, list, this.suggestSeen) : null
    if (shown) {
      const still = list.find((s) => shown.id === FOLDER_SUGGEST_TOAST_PREFIX + suggestionKey(s.spaceId, s.site))
      if (!still) this.toasts = this.toasts.filter((t) => t !== shown) // its tabs are gone (or the Space changed)
      else if (shown.text !== folderSuggestionText(still)) this.toasts = this.toasts.map((t) => (t === shown ? { ...t, text: folderSuggestionText(still) } : t))
      if (still) return
    }
    if (next) {
      const id = FOLDER_SUGGEST_TOAST_PREFIX + suggestionKey(next.spaceId, next.site)
      this.toasts = [...this.toasts.filter((t) => t.id !== id), { id, kind: 'folderSuggest', text: folderSuggestionText(next), archivedIds: [], folderSuggest: { spaceId: next.spaceId, site: next.site } }]
    }
  }

  /** "Create folder" on the offer: a smart folder named after the site, holding its loose tabs and collecting new ones. */
  acceptFolderSuggestion(spaceId: ID, site: string): void {
    const tabIds = this.model.openTabs.filter((t) => t.spaceId === spaceId && isLooseTab(t) && siteOf(t.url) === site).map((t) => t.id)
    this.toasts = this.toasts.filter((t) => t.id !== FOLDER_SUGGEST_TOAST_PREFIX + suggestionKey(spaceId, site))
    if (!tabIds.length) return this.emit()
    const f = this.model.createFolder({ spaceId, name: site, tabIds })
    this.model.setFolderRules(f.id, [site])
  }

  pushToast(t: Toast): void {
    this.toasts = [...this.toasts.filter((x) => x.id !== t.id), t]
    this.emit()
  }

  dismissToast(id: string): void {
    // The toast going away ends the undo window: the deleted Space is purged for good.
    if (id.startsWith(SPACE_DELETED_TOAST_PREFIX)) this.spaceTrash.purge(id.slice(SPACE_DELETED_TOAST_PREFIX.length))
    // "Not now" on a folder offer is remembered: that site is not offered again in that Space.
    if (id.startsWith(FOLDER_SUGGEST_TOAST_PREFIX) && this.toasts.some((t) => t.id === id)) {
      const d = this.declinedSuggestions()
      d.add(id.slice(FOLDER_SUGGEST_TOAST_PREFIX.length))
      this.db.kv.setRaw(FOLDER_SUGGEST_DECLINED_KEY, [...d].slice(-FOLDER_SUGGEST_DECLINED_MAX))
    }
    this.toasts = this.toasts.filter((t) => t.id !== id)
    this.emit()
  }

  // ── history ───────────────────────────────────────────────────────────────

  private historyListeners = new Set<() => void>()
  /** History rows changed (visits, titles, clearing) — the palette index refreshes its history slice. */
  // ── Zen (shared/zen.ts) ────────────────────────────────────────────────────
  private _zen: { on: boolean; task: string | null; allow: string[]; music: boolean; since: number; until: number | null } = { on: false, task: null, allow: [], music: false, since: 0, until: null }
  private lastZenPull = { what: '', at: 0 }
  private readonly zenListeners = new Set<() => void>()
  /** Task Zen: the tabs that were open when it began (tabs opened during it are never parked). */
  private zenStartIds: Set<ID> | null = null
  /** Task Zen: the tab you were on when it began (it stays if nothing else belongs to the task). */
  private zenStartActive: ID | null = null
  /** Task Zen: tabs out of the bar and the sidebar until Zen ends. Nothing about them is changed in the model. */
  zenParked: ReadonlySet<ID> = new Set()
  /** Task Zen: the sites pages may open on. */
  private zenSites: string[] = []

  get zen(): boolean {
    return this._zen.on
  }
  /** The task Zen is on for, or null (plain Zen, or off). */
  get zenTask(): string | null {
    return this._zen.on ? this._zen.task : null
  }
  /** When the session began and (a timed one) when it ends, epoch ms; null when off. */
  get zenClock(): { since: number; until: number | null } | null {
    return this._zen.on ? { since: this._zen.since, until: this._zen.until } : null
  }
  /** A page was turned back (a resting site, or one outside the task): one line in the shared log. */
  zenPull(url: string, now = Date.now()): void {
    if (!this._zen.on) return
    let what = url
    try {
      what = new URL(url).hostname.replace(/^www\./, '')
    } catch {
      /* keep it as written */
    }
    // One attempt can pass several checks (the navigation, then its redirect): count it once.
    if (what === this.lastZenPull.what && now - this.lastZenPull.at < 2000) return
    this.lastZenPull = { what, at: now }
    this.opts.logZenPull?.(what, now)
  }
  /** The state asks for your music to start. */
  get zenMusic(): boolean {
    return this._zen.on && this._zen.music
  }
  /**
   * The shared switch changed (read from the state file, or set directly by a test). Safe to call again with the
   * same state, and picks up a changed list of suggested sites mid-session.
   */
  setZen(next: boolean | { on: boolean; task?: string | null; allow?: readonly string[]; music?: boolean; since?: number; until?: number | null }): void {
    const n = typeof next === 'boolean' ? { on: next } : next
    const task = n.on && n.task?.trim() ? n.task.trim() : null
    const state = { on: n.on, task, allow: n.on && task ? [...(n.allow ?? [])] : [], music: n.on && n.music === true, since: n.on ? (n.since || (this._zen.on ? this._zen.since : Date.now())) : 0, until: n.on && n.until ? n.until : null }
    if (JSON.stringify(state) === JSON.stringify(this._zen)) return
    this._zen = state
    this.planZenTask()
    for (const l of this.zenListeners) l()
    this.emit()
  }
  /** The Zen command: flip it here and tell the rest of the Mac. Off clears the task; on from here has none. */
  toggleZen(): void {
    const on = !this._zen.on
    this.opts.publishZen?.(on)
    this.setZen(on)
  }
  onZen(l: () => void): () => void {
    this.zenListeners.add(l)
    return () => this.zenListeners.delete(l)
  }
  /** Does this address rest right now, in a tab? Task Zen: anything off the task's sites. Plain Zen: the resting list. */
  zenBlocks(url: string): boolean {
    if (!this._zen.on) return false
    if (this._zen.task) return !zenTaskAllows(url, this.zenSites, searchTemplate(this.settings))
    return zenBlocks(url, this.settings.zen.sites, this.settings.zen.exceptions)
  }
  /** The right panel stays usable in task Zen: only the resting list applies there. */
  zenBlocksPanel(url: string): boolean {
    return this._zen.on && zenBlocks(url, this.settings.zen.sites, this.settings.zen.exceptions)
  }
  /** Work out which tabs stay and which sites are open (task Zen), or put everything back (no task). */
  private planZenTask(): void {
    const z = this._zen
    if (!z.on || !z.task) {
      this.zenStartIds = null
      this.zenStartActive = null
      this.zenParked = new Set()
      this.zenSites = []
      return
    }
    if (!this.zenStartIds) {
      this.zenStartIds = new Set(this.model.openTabs.map((t) => t.id))
      this.zenStartActive = this.model.activeTabId
    }
    const start = this.model.openTabs.filter((t) => this.zenStartIds!.has(t.id))
    const plan = zenTaskPlan(start.map((t) => ({ id: t.id, title: t.customTitle ?? t.title, url: t.url })), z.task, z.allow, this.zenStartActive)
    this.zenParked = new Set(start.filter((t) => !plan.keep.has(t.id)).map((t) => t.id))
    this.zenSites = plan.sites
    this.zenFirstSettle = true
    try {
      this.settleZenTab()
    } finally {
      this.zenFirstSettle = false
    }
  }
  /** Never leave you on a parked tab while another tab is there to go to: one in this Space first, else any. */
  private settleZenTab(): void {
    const active = this.model.activeTabId
    if (!this.zenParked.size || !active || !this.zenParked.has(active)) return
    const free = this.model.openTabs.filter((t) => !this.zenParked.has(t.id) && t.snoozedUntil === undefined)
    const here = this.model.activeSpaceId
    const to = free.filter((t) => t.spaceId === here).sort((a, b) => b.lastFocusedAt - a.lastFocusedAt)[0] ?? (this.zenFirstSettle ? free.sort((a, b) => b.lastFocusedAt - a.lastFocusedAt)[0] : undefined)
    if (to) this.model.activateTab(to.id)
  }
  /** True only while task Zen is being started (then a kept tab in another Space may be gone to). */
  private zenFirstSettle = false

  // ── Live clippings (pieces of pages pinned to the tab bar) ─────────────────
  private _clippings: Clipping[] | null = null
  get clippings(): Clipping[] {
    this._clippings ??= sanitizeClippings(this.db.kv.getRaw(CLIPPINGS_KEY))
    return this._clippings
  }
  setClippings(next: Clipping[]): void {
    if (next === this._clippings) return
    this._clippings = next.slice(0, MAX_CLIPPINGS)
    this.db.kv.setRaw(CLIPPINGS_KEY, this._clippings)
    this.emit()
  }

  // ── Calendar Spaces ────────────────────────────────────────────────────────
  readonly calendar = new CalendarSpaces({
    helperPath: () => this.opts.calendarHelperPath ?? '',
    settings: () => this.settings.calendar,
    spaces: () => this.model.spaces.map((s) => ({ id: s.id, name: s.name, kind: s.kind, private: s.private })),
    activeSpaceId: () => this.model.activeSpaceId,
    offer: (event, space) =>
      this.pushToast({ id: `calendar-${event.start}`, kind: 'calendarSpace', text: `${event.title || 'An event'} ${event.start > Date.now() ? 'is about to start' : 'has started'}. Switch to ${space.name}?`, archivedIds: [], spaceId: space.id }),
    changed: () => this.emit(),
  })

  // ── Trail (which page led to which) ────────────────────────────────────────
  /** The newest step of each tab in this run. */
  private readonly trailAt = new Map<string, number>()
  private trailPruned = 0
  /** A tab landed on a page. Not for Incognito tabs, internal pages or a favorite's home being restored. */
  recordTrail(tabId: string, url: string): void {
    if (!this.settings.privacy.trail || !/^https?:/i.test(url) || this.isPrivateTab(tabId)) return
    const tab = this.model.getTab(tabId)
    if (!tab) return
    let own = this.trailAt.get(tabId)
    if (own === undefined) {
      // First page of this tab in this run: carry on from where its trail stopped (a restored tab reloading its page
      // is not a new step).
      const last = this.db.trail.lastOfTab(tabId)
      if (last) {
        own = last.id
        this.trailAt.set(tabId, last.id)
        if (last.url === url) return
      }
    } else if (this.db.trail.get(own)?.url === url) return // a reload
    const opener = tab.parentId ? this.trailAt.get(tab.parentId) : undefined
    const id = this.db.trail.add({ tabId, spaceId: tab.spaceId, url, title: tab.url === url ? (tab.customTitle ?? tab.title) : '', at: Date.now(), ...trailOrigin(own, opener) })
    this.trailAt.set(tabId, id)
    this.pruneTrail()
  }
  /** The page's title arrived: put it on the tab's current step. */
  titleTrail(tabId: string, url: string, title: string): void {
    const id = this.trailAt.get(tabId)
    if (id !== undefined && title && this.db.trail.get(id)?.url === url) this.db.trail.setTitle(id, title)
  }
  get trailSaved(): Record<string, string> {
    return sanitizeTrailSaved(this.db.kv.getRaw(TRAIL_SAVED_KEY))
  }
  /** Name a day (kept past the retention time), or pass null to drop the name. */
  saveTrailDay(day: string, name: string | null): void {
    if (!trailDayRange(day)) return
    const saved = this.trailSaved
    if (name?.trim()) saved[day] = name.trim()
    else delete saved[day]
    this.db.kv.setRaw(TRAIL_SAVED_KEY, sanitizeTrailSaved(saved))
  }
  trailDays(): TrailDay[] {
    const saved = this.trailSaved
    return this.db.trail.days().map((d) => ({ ...d, ...(saved[d.day] ? { name: saved[d.day] } : {}) }))
  }
  trailDay(day: string): TrailStep[] {
    const r = trailDayRange(day)
    return r ? this.db.trail.between(r[0], r[1]) : []
  }
  deleteTrailDay(day: string): void {
    const r = trailDayRange(day)
    if (!r) return
    this.db.trail.deleteBetween(r[0], r[1])
    this.saveTrailDay(day, null)
  }
  /** Clearing history clears the trail of the same time (saved names of emptied days go too). */
  clearTrail(since: number | null): void {
    this.db.trail.deleteSince(since)
    const have = new Set(this.db.trail.days().map((d) => d.day))
    const saved = this.trailSaved
    for (const day of Object.keys(saved)) if (!have.has(day)) delete saved[day]
    this.db.kv.setRaw(TRAIL_SAVED_KEY, saved)
    this.trailAt.clear()
  }
  /** At most once an hour: drop days older than the retention time, except saved ones. */
  private pruneTrail(now = Date.now()): void {
    if (now - this.trailPruned < 3_600_000) return
    this.trailPruned = now
    const cutoff = trailDayOf(now - this.settings.privacy.trailKeepDays * 86_400_000)
    const saved = this.trailSaved
    for (const d of this.db.trail.days()) if (d.day < cutoff && !saved[d.day]) this.deleteTrailDay(d.day)
  }

  // ── Scenes (saved arrangements of a Space) ─────────────────────────────────
  private _scenes: Scene[] | null = null
  private readonly sceneListeners = new Set<() => void>()
  get scenes(): Scene[] {
    this._scenes ??= sanitizeScenes(this.db.kv.getRaw(SCENES_KEY))
    return this._scenes
  }
  setScenes(next: Scene[]): void {
    this._scenes = next
    this.db.kv.setRaw(SCENES_KEY, next)
    for (const l of this.sceneListeners) l()
  }
  onScenes(l: () => void): () => void {
    this.sceneListeners.add(l)
    return () => this.sceneListeners.delete(l)
  }
  // ── Read Later (right panel) ───────────────────────────────────────────────
  private _readLater: ReadLaterItem[] | null = null
  private readonly readLaterListeners = new Set<() => void>()
  get readLater(): ReadLaterItem[] {
    this._readLater ??= sanitizeReadLater(this.db.kv.getRaw(READ_LATER_KEY))
    return this._readLater
  }
  /** Save a page (returns false when it can't be saved: private Space, not a web page). */
  saveReadLater(tabId: string): boolean {
    const t = this.model.getTab(tabId)
    if (!t || this.isPrivateTab(tabId)) return false
    const next = addReadLater(this.readLater, { url: t.url, title: t.customTitle ?? t.title, faviconUrl: t.faviconUrl ?? undefined }, { id: randomUUID(), now: Date.now() })
    if (next === this.readLater) return false
    this.setReadLater(next)
    return true
  }
  removeReadLater(id: string): void {
    this.setReadLater(removeReadLater(this.readLater, id))
  }
  private setReadLater(next: ReadLaterItem[]): void {
    this._readLater = next
    this.db.kv.setRaw(READ_LATER_KEY, next)
    for (const l of this.readLaterListeners) l()
  }
  onReadLater(l: () => void): () => void {
    this.readLaterListeners.add(l)
    return () => this.readLaterListeners.delete(l)
  }

  // ── Page notes (right panel → Notes) ──────────────────────────────────────
  private readonly notesListeners = new Set<() => void>()
  note(key: string): PageNote | null {
    const r = this.db.raw.prepare('SELECT key, url, title, text, updated_at FROM page_notes WHERE key = ?').get(key) as { key: string; url: string; title: string; text: string; updated_at: number } | undefined
    return r ? { key: r.key, url: r.url, title: r.title, text: r.text, updatedAt: r.updated_at } : null
  }
  recentNotes(limit = NOTES_RECENT_LIMIT): PageNote[] {
    return (this.db.raw.prepare('SELECT key, url, title, text, updated_at FROM page_notes ORDER BY updated_at DESC LIMIT ?').all(limit) as { key: string; url: string; title: string; text: string; updated_at: number }[]).map((r) => ({ key: r.key, url: r.url, title: r.title, text: r.text, updatedAt: r.updated_at }))
  }
  /** Save (empty text deletes). The key must be the page's own noteKey. */
  saveNote(page: { url: string; title: string }, text: string): boolean {
    const key = noteKey(page.url)
    if (!key) return false
    const body = text.slice(0, NOTE_MAX_CHARS)
    if (!body.trim()) this.db.raw.prepare('DELETE FROM page_notes WHERE key = ?').run(key)
    else
      this.db.raw
        .prepare('INSERT INTO page_notes (key, url, title, text, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET url = excluded.url, title = excluded.title, text = excluded.text, updated_at = excluded.updated_at')
        .run(key, page.url, page.title.slice(0, 300) || page.url, body, Date.now())
    for (const l of this.notesListeners) l()
    return true
  }
  deleteNote(key: string): void {
    this.db.raw.prepare('DELETE FROM page_notes WHERE key = ?').run(key)
    for (const l of this.notesListeners) l()
  }

  // ── My notes (right panel → Notes → My notes): free-standing notes ─────────
  myNote(id: string): MyNote | null {
    const r = this.db.raw.prepare('SELECT id, text, created_at, updated_at FROM notes WHERE id = ?').get(id) as { id: string; text: string; created_at: number; updated_at: number } | undefined
    return r ? { id: r.id, text: r.text, createdAt: r.created_at, updatedAt: r.updated_at } : null
  }
  /** Newest first; `query` matches anywhere in the text (case-insensitive for ASCII). */
  myNotes(query = '', limit = MY_NOTES_LIMIT): MyNote[] {
    const q = query.trim()
    const rows = (
      q
        ? this.db.raw.prepare("SELECT id, text, created_at, updated_at FROM notes WHERE text LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT ?").all(likePattern(q), limit)
        : this.db.raw.prepare('SELECT id, text, created_at, updated_at FROM notes ORDER BY updated_at DESC LIMIT ?').all(limit)
    ) as { id: string; text: string; created_at: number; updated_at: number }[]
    return rows.map((r) => ({ id: r.id, text: r.text, createdAt: r.created_at, updatedAt: r.updated_at }))
  }
  createMyNote(text = ''): MyNote {
    const now = Date.now()
    const n: MyNote = { id: randomUUID(), text: text.slice(0, NOTE_MAX_CHARS), createdAt: now, updatedAt: now }
    this.db.raw.prepare('INSERT INTO notes (id, text, created_at, updated_at) VALUES (?, ?, ?, ?)').run(n.id, n.text, n.createdAt, n.updatedAt)
    for (const l of this.notesListeners) l()
    return n
  }
  /** Save a note's text (an unknown id is ignored; empty text is kept until you leave the note). */
  saveMyNote(id: string, text: string): boolean {
    const r = this.db.raw.prepare('UPDATE notes SET text = ?, updated_at = ? WHERE id = ?').run(text.slice(0, NOTE_MAX_CHARS), Date.now(), id)
    if (r.changes) for (const l of this.notesListeners) l()
    return r.changes > 0
  }
  deleteMyNote(id: string): void {
    const r = this.db.raw.prepare('DELETE FROM notes WHERE id = ?').run(id)
    if (r.changes) for (const l of this.notesListeners) l()
  }
  /** Drop a note left empty (on leaving it). */
  dropMyNoteIfEmpty(id: string): void {
    const r = this.db.raw.prepare("DELETE FROM notes WHERE id = ? AND trim(text) = ''").run(id)
    if (r.changes) for (const l of this.notesListeners) l()
  }

  onNotes(l: () => void): () => void {
    this.notesListeners.add(l)
    return () => this.notesListeners.delete(l)
  }

  onHistory(l: () => void): () => void {
    this.historyListeners.add(l)
    return () => this.historyListeners.delete(l)
  }
  historyChanged(): void {
    for (const l of this.historyListeners) l()
  }

  recordVisit(url: string, title: string, typed: boolean): void {
    if (!/^https?:/i.test(url)) return
    this.db.history.recordVisit({ url, title, typed, at: Date.now() })
    this.historyChanged()
  }

  updateHistoryTitle(url: string, title: string): void {
    if (/^https?:/i.test(url) && title) {
      this.db.history.updateTitle(url, title)
      this.historyChanged()
    }
  }

  // ── settings / session ────────────────────────────────────────────────────

  setSettings(patch: DeepPartial<Settings>): void {
    const prev = this.settings
    this.settings = mergeSettings(prev, patch)
    this.db.kv.setSettings(this.settings)
    for (const l of this.settingsListeners) l(this.settings, prev)
    this.emit()
  }

  /** Reset one setting (dot path; shortcut ids may contain dots: "shortcuts.tab.new"), or all. */
  resetSetting(path?: string): Settings {
    if (!path) {
      this.replaceSettings(DEFAULT_SETTINGS)
      return this.settings
    }
    const keys = path.startsWith('shortcuts.') ? ['shortcuts', path.slice('shortcuts.'.length)] : path.split('.')
    let def: unknown = DEFAULT_SETTINGS
    for (const k of keys) def = (def as Record<string, unknown>)?.[k]
    if (def === undefined) throw new Error(`Unknown setting: ${path}`)
    const patch: Record<string, unknown> = {}
    let cur = patch
    keys.forEach((k, i) => {
      if (i === keys.length - 1) cur[k] = def
      else cur = cur[k] = {} as Record<string, unknown>
    })
    this.setSettings(patch as DeepPartial<Settings>)
    return this.settings
  }

  exportSettings(): string {
    return JSON.stringify(this.settings, null, 2)
  }

  /** Import a settings JSON (validated + migrated; invalid sections fall back to defaults). */
  importSettings(json: string): { ok: boolean; error?: string } {
    try {
      const raw = JSON.parse(json) as unknown
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'That file is not a Lumen settings export.' }
      this.replaceSettings(loadSettings(raw))
      return { ok: true }
    } catch {
      return { ok: false, error: 'That file is not valid JSON.' }
    }
  }

  exportTheme(name: string): string {
    return JSON.stringify(themeFromSettings(this.settings, name), null, 2)
  }

  /** Apply a theme file. Validated against ThemeSchema; nothing changes when it is invalid. */
  importTheme(json: string): { ok: boolean; error?: string; name?: string } {
    const r = parseTheme(json)
    if (!r.ok) return { ok: false, error: r.error }
    this.setSettings(themeToPatch(r.theme))
    return { ok: true, name: r.theme.name }
  }

  resetTheme(): void {
    this.setSettings(defaultThemePatch())
  }

  private replaceSettings(next: Settings): void {
    const prev = this.settings
    this.settings = next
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
    const priv = this.privateSpaceIds()
    if (this.model.hasPendingChanges()) this.db.tabs.applyChanges(scrubChanges(this.model.drainChanges(), priv))
    this.db.kv.setClosedStack(scrubTabs([...this.model.closedStack], priv))
    const firstNormal = this.model.spaces.find((s) => !s.private && s.kind !== 'inbox' && s.kind !== 'quick')?.id ?? null
    this.db.kv.setWindowSession(
      scrubSession(
        { ...this.session, activeSpaceId: this.model.activeSpaceId, activeTabBySpace: { ...this.model.activeTabBySpace } },
        priv,
        firstNormal,
      ),
    )
  }

  /** Clean shutdown: the focused tab was looked at until now; record when we closed. */
  shutdown(focusedTabIds: ID[]): void {
    const now = Date.now()
    this.model.applyLastFocused(focusedTabIds.filter((id) => this.model.getTab(id)).map((id) => ({ id, lastFocusedAt: now })))
    this.session.lastSeenAt = now
    this.flush()
    this.snoozer?.stop()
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
