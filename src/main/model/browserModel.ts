/**
 * Pure, Electron-free domain model for Spaces and tabs-as-tasks.
 *
 * ORDERING DESIGN (read this first)
 * Every tab lives in exactly one container, and `order` is dense 0..n-1 inside it:
 *   - locked grid   (tab.pinned)                         -> per Space
 *   - top level     (!pinned && parentId === null)       -> per Space (loose tabs and parents)
 *   - subpages      (parentId === parent.id)             -> per parent
 * Subpages: max depth 2 (a child's parent has no parent). A locked tab may be a parent (its subpages
 * stay unlocked and keep their parent when it locks/unlocks); a locked tab is never itself a subpage. Folders (Sigma-style sidebar) hold loose top-level tabs; a folder is a top-level item
 * itself, so a Space's top level is a mixed sequence of loose tabs and folders sharing one dense
 * `order`, and the tabs of a folder (`tab.folderId`) have their own dense order:
 *   - folder        (!pinned && !parentId && folderId === f.id)
 * A parent's subpages always follow it (they never carry a folderId). Display (`visualOrder`):
 * locked grid, then the top level depth-first, skipping the children of collapsed parents and the
 * tabs of collapsed folders.
 */
import { matchSmartFolder, parseRules } from '../../shared/smartFolders'
import { normalizeSpaceIcon } from '../../shared/spaceIcons'
import type { Folder, ID, Space, Tab } from '../../shared/model'
import { DEFAULT_FOLDER_NAME, QUICK_SEARCH_NAME, SEED_SPACES, SPACE_PALETTE } from '../../shared/model'
import type { Settings } from '../../shared/settings'
import { ModelError } from './errors'

/** How many recently visited tabs per Space are remembered for picking the tab after a close. */
const VISITED_LIMIT = 50

export { ModelError }

export const CLOSED_STACK_LIMIT = 25
/** Sort key that keeps the Inbox after every normal Space. */
const INBOX_ORDER = 1_000_000

export interface ModelDeps {
  now: () => number
  newId: () => string
  settings: () => Settings
  /** Profiles (Phase 7). Without it Spaces keep their own `persist:space-<id>` partition (unit tests). */
  profiles?: { partitionOf(profileId: string): string | null; defaultId: string }
}

export interface ModelInit {
  spaces?: Space[]
  folders?: Folder[]
  tabs?: Tab[]
  activeSpaceId?: ID | null
  activeTabBySpace?: Record<ID, ID>
  /** Persisted Done/closed stack (oldest first, newest last). */
  closedStack?: Tab[]
}

export interface ChangeBatch {
  upsert: { spaces: Space[]; folders: Folder[]; tabs: Tab[] }
  delete: { spaces: ID[]; folders: ID[]; tabs: ID[] }
}

export type TabMetaPatch = Partial<Pick<Tab, 'url' | 'title' | 'faviconUrl' | 'navHistory' | 'zoom'>>

export interface MoveTabOptions {
  /** Target Space (default: current). */
  spaceId?: ID
  /**
   * ID = become a child of that tab, null = top level, undefined = keep the current parent
   * (top level when changing Space or unlocking).
   */
  parentId?: ID | null
  /** true = locked grid, false = unlock, undefined = keep. */
  pinned?: boolean
  /**
   * ID = move into that folder (loose tabs only), null = out of any folder, undefined = keep the
   * current folder (when staying in the Space as a top-level tab), else none.
   */
  folderId?: ID | null
  /** Final position among the destination siblings (folders count as siblings at the top level), or in the locked grid (clamped). */
  index: number
}

/** Everything needed to bring a deleted Space back with its tabs, folders and place in the order. */
export interface SpaceBackup {
  space: Space
  /** Position among the normal Spaces when it was deleted. */
  index: number
  tabs: Tab[]
  folders: Folder[]
  activeTabId: ID | null
  closed: Tab[]
}

type Container =
  | { kind: 'pinned'; spaceId: ID }
  | { kind: 'top'; spaceId: ID }
  | { kind: 'folder'; folderId: ID }
  | { kind: 'children'; parentId: ID }

/** A Space's top level mixes loose tabs and folders. */
type TopItem = Tab | Folder
const isFolder = (x: TopItem): x is Folder => !('url' in x)

const HEX = /^#[0-9a-fA-F]{6}$/

const clone = <T>(v: T): T => structuredClone(v)

const isInbox = (s: Space) => s.kind === 'inbox'
const isQuick = (s: Space) => s.kind === 'quick'
/** Inbox and Quick Search: built-in Spaces outside the user's Space list and ⌘1–9. */
const isBuiltIn = (s: Space) => isInbox(s) || isQuick(s)
/** Normal Spaces first, then the Inbox, then Quick Search. */
const rank = (s: Space) => (isQuick(s) ? 2 : isInbox(s) ? 1 : 0)

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export class BrowserModel {
  private readonly _spaces = new Map<ID, Space>()
  private readonly _tabs = new Map<ID, Tab>()
  private readonly _folders = new Map<ID, Folder>()
  private _activeSpaceId: ID | null = null
  private _activeTabBySpace: Record<ID, ID> = {}
  private closed: Tab[] = []

  private upS = new Set<ID>()
  private upT = new Set<ID>()
  private upF = new Set<ID>()
  private delF = new Set<ID>()
  /** Space to return to when Quick Search is left with its toggle. Not persisted. */
  private quickReturn: ID | null = null
  private delS = new Set<ID>()
  private delT = new Set<ID>()
  private listeners = new Set<() => void>()

  private readonly deps: ModelDeps

  constructor(init: ModelInit, deps: ModelDeps) {
    this.deps = deps
    for (const s of init.spaces ?? []) this._spaces.set(s.id, clone(s))
    for (const t of init.tabs ?? []) this._tabs.set(t.id, clone(t))
    for (const f of init.folders ?? []) this._folders.set(f.id, clone(f))
    const first = this.normalSpaces()[0] ?? this.sortedSpaces()[0]
    // Quick Search is temporary: never start in it.
    const startSpace = init.activeSpaceId ? this._spaces.get(init.activeSpaceId) : undefined
    this._activeSpaceId = startSpace && !isQuick(startSpace) ? startSpace.id : (first?.id ?? null)
    for (const [sid, tid] of Object.entries(init.activeTabBySpace ?? {})) {
      const t = this._tabs.get(tid)
      if (t && t.spaceId === sid && this._spaces.has(sid)) this._activeTabBySpace[sid] = tid
    }
    this.closed = (init.closedStack ?? []).slice(-CLOSED_STACK_LIMIT).map((t) => clone(t))
  }

  // ---------------------------------------------------------------- reads

  /** All Spaces: normal ones by order, then the Inbox, then Quick Search (when it exists). Objects are live: treat as read-only. */
  get spaces(): readonly Space[] {
    return this.sortedSpaces()
  }
  /** All folders (live objects: read-only), by Space then order. */
  get folders(): readonly Folder[] {
    return [...this._folders.values()].sort((a, b) => (a.spaceId < b.spaceId ? -1 : a.spaceId > b.spaceId ? 1 : a.order - b.order))
  }
  getFolder(id: ID): Folder | undefined {
    return this._folders.get(id)
  }
  get tabs(): readonly Tab[] {
    return [...this._tabs.values()]
  }
  /** Tabs that are open (not snoozed). Snoozed tabs live in `snoozedTabs`. */
  get openTabs(): Tab[] {
    return [...this._tabs.values()].filter((t) => t.snoozedUntil === undefined)
  }
  /** Snoozed tabs, soonest wake first (copies). */
  get snoozedTabs(): Tab[] {
    return [...this._tabs.values()]
      .filter((t) => t.snoozedUntil !== undefined)
      .sort((a, b) => a.snoozedUntil! - b.snoozedUntil! || (a.id < b.id ? -1 : 1))
      .map((t) => clone(t))
  }
  get activeSpaceId(): ID | null {
    return this._activeSpaceId
  }
  get activeTabBySpace(): Readonly<Record<ID, ID>> {
    return this._activeTabBySpace
  }
  /** Active tab of the active Space, or null. */
  get activeTabId(): ID | null {
    return this._activeSpaceId ? (this._activeTabBySpace[this._activeSpaceId] ?? null) : null
  }
  get closedTabCount(): number {
    return this.closed.length
  }
  /** The Done/closed stack (copies, oldest first, last 25), for persistence. */
  get closedStack(): Tab[] {
    return this.closed.map((t) => clone(t))
  }
  now(): number {
    return this.deps.now()
  }
  getTab(id: ID): Tab | undefined {
    return this._tabs.get(id)
  }
  getSpace(id: ID): Space | undefined {
    return this._spaces.get(id)
  }
  isLocked(id: ID): boolean {
    return this.needTab(id).pinned
  }
  /** Child ids of a parent, in order. */
  childrenOf(id: ID): ID[] {
    return this.tabItems({ kind: 'children', parentId: id }).map((t) => t.id)
  }

  /** Locked grid, then the top level depth-first. Children of collapsed parents are hidden unless includeCollapsed. */
  visualOrder(spaceId: ID, opts: { includeCollapsed?: boolean } = {}): ID[] {
    this.needSpace(spaceId)
    const out: ID[] = []
    const withKids = (t: Tab) => {
      out.push(t.id)
      if (t.collapsed && !opts.includeCollapsed) return
      for (const c of this.tabItems({ kind: 'children', parentId: t.id })) out.push(c.id)
    }
    for (const t of this.tabItems({ kind: 'pinned', spaceId })) withKids(t)
    for (const item of this.topSequence(spaceId)) {
      if (!isFolder(item)) withKids(item)
      else if (!item.collapsed || opts.includeCollapsed) for (const t of this.tabItems({ kind: 'folder', folderId: item.id })) withKids(t)
    }
    return out
  }

  // --------------------------------------------------------------- events

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  hasPendingChanges(): boolean {
    return this.upS.size + this.upT.size + this.upF.size + this.delS.size + this.delT.size + this.delF.size > 0
  }

  /** Return and clear everything mutated since the last drain (for one storage transaction). */
  drainChanges(): ChangeBatch {
    const pick = <T>(ids: Set<ID>, map: Map<ID, T>): T[] =>
      [...ids].flatMap((id) => {
        const v = map.get(id)
        return v ? [clone(v)] : []
      })
    const batch: ChangeBatch = {
      upsert: { spaces: pick(this.upS, this._spaces), folders: pick(this.upF, this._folders), tabs: pick(this.upT, this._tabs) },
      delete: { spaces: [...this.delS], folders: [...this.delF], tabs: [...this.delT] },
    }
    this.upS.clear()
    this.upT.clear()
    this.upF.clear()
    this.delS.clear()
    this.delT.clear()
    this.delF.clear()
    return batch
  }

  private emit() {
    for (const l of [...this.listeners]) l()
  }
  private markS(s: Space) {
    this.delS.delete(s.id)
    this.upS.add(s.id)
  }
  private markT(t: Tab) {
    this.delT.delete(t.id)
    this.upT.add(t.id)
  }
  private markF(f: Folder) {
    this.delF.delete(f.id)
    this.upF.add(f.id)
  }

  // ---------------------------------------------------------------- seed

  /** Create the default Spaces on first run (the Inbox doesn't count). Returns true if it seeded. */
  seedIfEmpty(): boolean {
    if (this.normalSpaces().length > 0) return false
    SEED_SPACES.forEach((s, i) => this.addSpace({ name: s.name, color: s.color, icon: s.icon }, i))
    this._activeSpaceId = this.normalSpaces()[0]?.id ?? null
    this.emit()
    return true
  }

  // -------------------------------------------------------------- spaces

  createSpace(input: { name: string; color: string; icon?: string; private?: boolean; profileId?: string }): Space {
    const s = this.addSpace(input, this.normalSpaces().length)
    if (!this._activeSpaceId) this._activeSpaceId = s.id
    this.emit()
    return clone(s)
  }

  /** Creates the single Inbox Space if missing (idempotent). Never changes the active Space. */
  ensureInbox(): Space {
    const existing = [...this._spaces.values()].find(isInbox)
    if (existing) return clone(existing)
    const id = this.deps.newId()
    const s: Space = {
      id,
      name: 'Inbox',
      color: '#6b7f99',
      order: INBOX_ORDER,
      createdAt: this.deps.now(),
      partition: this.deps.profiles?.partitionOf(this.deps.profiles.defaultId) ?? 'persist:space-inbox',
      kind: 'inbox',
    }
    if (this.deps.profiles) s.profileId = this.deps.profiles.defaultId
    this._spaces.set(id, s)
    this.markS(s)
    this.emit()
    return clone(s)
  }

  /** Creates the temporary Quick Search Space if missing (idempotent). Never changes the active Space. */
  ensureQuick(): Space {
    const existing = [...this._spaces.values()].find(isQuick)
    if (existing) return clone(existing)
    const id = this.deps.newId()
    const s: Space = {
      id,
      name: QUICK_SEARCH_NAME,
      color: '#3f4756',
      order: INBOX_ORDER + 1,
      createdAt: this.deps.now(),
      partition: this.deps.profiles?.partitionOf(this.deps.profiles.defaultId) ?? 'persist:space-quick',
      kind: 'quick',
    }
    if (this.deps.profiles) s.profileId = this.deps.profiles.defaultId
    this._spaces.set(id, s)
    this.markS(s)
    this.emit()
    return clone(s)
  }

  /** The Quick Search Space, if it has been created. */
  quickSpace(): Space | undefined {
    const q = [...this._spaces.values()].find(isQuick)
    return q ? clone(q) : undefined
  }

  /**
   * Quick Search on/off. Entering remembers the current Space and activates Quick Search (created
   * lazily); leaving returns to the remembered Space (or the first normal Space) and clears Quick
   * Search's tabs. `clearedTabIds` are the tabs that were closed (not archived) by leaving.
   */
  toggleQuick(): { entered: boolean; spaceId: ID; clearedTabIds: ID[] } {
    const cur = this._activeSpaceId ? this._spaces.get(this._activeSpaceId) : undefined
    if (cur && isQuick(cur)) {
      const back = this.quickReturn ? this._spaces.get(this.quickReturn) : undefined
      const target = back && !isQuick(back) ? back : this.normalSpaces()[0]
      this.quickReturn = null
      if (!target) throw new ModelError('no_spaces', 'No Space to return to')
      const before = [...this._tabs.values()].filter((t) => t.spaceId === cur.id).map((t) => t.id)
      this.doActivateSpace(target.id)
      this.emit()
      return { entered: false, spaceId: target.id, clearedTabIds: before }
    }
    const q = this.ensureQuick()
    this.quickReturn = cur?.id ?? null
    this.doActivateSpace(q.id)
    this.emit()
    return { entered: true, spaceId: q.id, clearedTabIds: [] }
  }

  /** Close every Quick Search tab (not archived, not on the reopen stack). Returns the closed ids. */
  clearQuick(): ID[] {
    const q = [...this._spaces.values()].find(isQuick)
    if (!q) return []
    const ids = this.clearSpaceTabs(q.id)
    if (ids.length) this.emit()
    return ids
  }

  private clearSpaceTabs(spaceId: ID): ID[] {
    const ids = [...this._tabs.values()].filter((t) => t.spaceId === spaceId).map((t) => t.id)
    for (const id of ids) {
      this._tabs.delete(id)
      this.upT.delete(id)
      this.delT.add(id)
    }
    delete this._activeTabBySpace[spaceId]
    return ids
  }

  /** Leaving Quick Search by any route clears it. */
  private leaveQuickFor(nextSpaceId: ID) {
    const cur = this._activeSpaceId ? this._spaces.get(this._activeSpaceId) : undefined
    if (cur && isQuick(cur) && cur.id !== nextSpaceId) this.clearSpaceTabs(cur.id)
  }

  private addSpace(input: { name: string; color: string; icon?: string; private?: boolean; profileId?: string }, order: number): Space {
    const name = this.cleanName(input.name, 'Space name')
    if (!HEX.test(input.color)) throw new ModelError('invalid_argument', `Invalid color: ${input.color}`)
    const id = this.deps.newId()
    const s: Space = {
      id,
      name,
      color: input.color,
      order,
      createdAt: this.deps.now(),
      partition: input.private ? `space-private-${id}` : `persist:space-${id}`,
    }
    const prof = this.deps.profiles
    if (prof && !input.private) {
      const profileId = input.profileId ?? prof.defaultId
      const partition = prof.partitionOf(profileId)
      if (!partition) throw new ModelError('invalid_argument', `Unknown profile: ${profileId}`)
      s.profileId = profileId
      s.partition = partition
    }
    if (input.private) s.private = true
    const icon = normalizeSpaceIcon(input.icon)
    if (icon) s.icon = icon
    this._spaces.set(id, s)
    this.markS(s)
    return s
  }

  updateSpace(id: ID, patch: { name?: string; color?: string; icon?: string | null }): Space {
    const s = this.needSpace(id)
    if (patch.name !== undefined) s.name = this.cleanName(patch.name, 'Space name')
    if (patch.color !== undefined) {
      if (!HEX.test(patch.color)) throw new ModelError('invalid_argument', `Invalid color: ${patch.color}`)
      s.color = patch.color
    }
    if (patch.icon !== undefined) {
      if (patch.icon === null || patch.icon === '') delete s.icon
      else {
        const icon = normalizeSpaceIcon(patch.icon)
        if (icon) s.icon = icon
        else delete s.icon // not a Lucide value (e.g. an emoji): no icon
      }
    }
    this.markS(s)
    this.emit()
    return clone(s)
  }

  /** Point a (non-private) Space at another profile; its effective partition follows. Returns true if it changed. */
  setSpaceProfile(id: ID, profileId: string): boolean {
    const s = this.needSpace(id)
    const prof = this.deps.profiles
    if (s.private) throw new ModelError('invalid_argument', 'Private Spaces do not use a profile')
    if (!prof) throw new ModelError('invalid_argument', 'Profiles are not available')
    const partition = prof.partitionOf(profileId)
    if (!partition) throw new ModelError('invalid_argument', `Unknown profile: ${profileId}`)
    if (s.profileId === profileId && s.partition === partition) return false
    s.profileId = profileId
    s.partition = partition
    this.markS(s)
    this.emit()
    return true
  }

  /**
   * Incognito switch for an existing normal Space. On: the Space moves to an in-memory partition (its tabs
   * reload there; no history; nothing of it is written to disk, so it is gone after quit) and every one of its
   * rows is marked changed so the persistence scrub deletes what was already stored. The profile partition is
   * never touched or erased. Off: back onto its profile (kept in memory while private, else Personal), and the
   * Space with its tabs and folders is written again. Returns true if it changed.
   */
  setSpacePrivate(id: ID, on: boolean): boolean {
    const s = this.needSpace(id)
    if (isBuiltIn(s)) throw new ModelError('invalid_argument', 'This Space cannot be made private')
    if (!!s.private === on) return false
    if (on) {
      s.private = true
      s.partition = `space-private-${id}`
    } else {
      delete s.private
      const prof = this.deps.profiles
      const profileId = s.profileId && prof?.partitionOf(s.profileId) ? s.profileId : prof?.defaultId
      const partition = profileId ? prof?.partitionOf(profileId) : undefined
      if (profileId && partition) {
        s.profileId = profileId
        s.partition = partition
      } else s.partition = `persist:space-${id}`
    }
    this.markS(s)
    for (const t of this._tabs.values()) if (t.spaceId === id) this.markT(t)
    for (const f of this._folders.values()) if (f.spaceId === id) this.markF(f)
    this.emit()
    return true
  }

  /** Number of Spaces using a profile. */
  profileUsage(profileId: string): number {
    return [...this._spaces.values()].filter((s) => !s.private && s.profileId === profileId).length
  }

  /**
   * Deletes the Space with its tabs and folders. Returns the removed tab ids (so views can be
   * destroyed) and a `backup` that `restoreSpace` can bring back. The Inbox and Quick Search can't be deleted.
   */
  deleteSpace(id: ID): { tabIds: ID[]; backup: SpaceBackup } {
    const s = this.needSpace(id)
    if (isBuiltIn(s)) throw new ModelError('invalid_argument', 'This Space cannot be deleted')
    if (this.normalSpaces().length <= 1) throw new ModelError('last_space', 'Cannot delete the last Space')
    if (this._activeSpaceId === id) {
      const list = this.normalSpaces()
      const i = list.findIndex((x) => x.id === id)
      const neighbor = list[i + 1] ?? list[i - 1]
      if (neighbor) this.doActivateSpace(neighbor.id)
    }
    const backup: SpaceBackup = {
      space: clone(s),
      index: this.normalSpaces().findIndex((x) => x.id === id),
      tabs: [...this._tabs.values()].filter((t) => t.spaceId === id).map((t) => clone(t)),
      folders: [...this._folders.values()].filter((f) => f.spaceId === id).map((f) => clone(f)),
      activeTabId: this._activeTabBySpace[id] ?? null,
      closed: this.closed.filter((t) => t.spaceId === id).map((t) => clone(t)),
    }
    const tabIds = backup.tabs.map((t) => t.id)
    for (const tid of tabIds) {
      this._tabs.delete(tid)
      this.upT.delete(tid)
      this.delT.add(tid)
    }
    for (const f of backup.folders) {
      this._folders.delete(f.id)
      this.upF.delete(f.id)
      this.delF.add(f.id)
    }
    this._spaces.delete(s.id)
    this.upS.delete(s.id)
    this.delS.add(s.id)
    delete this._activeTabBySpace[id]
    this.closed = this.closed.filter((t) => t.spaceId !== id)
    this.normalSpaces().forEach((sp, i) => {
      if (sp.order !== i) {
        sp.order = i
        this.markS(sp)
      }
    })
    this.emit()
    return { tabIds, backup }
  }

  /** Undo of `deleteSpace`: same ids, tabs, folders and place in the Space order. Activates it by default. */
  restoreSpace(backup: SpaceBackup, opts: { activate?: boolean } = {}): Space {
    const sp = clone(backup.space)
    if (this._spaces.has(sp.id)) throw new ModelError('invalid_argument', 'Space already exists')
    // A profile deleted in the meantime: fall back to the default one.
    const prof = this.deps.profiles
    if (prof && !sp.private && sp.profileId) {
      const part = prof.partitionOf(sp.profileId)
      if (part) sp.partition = part
      else {
        sp.profileId = prof.defaultId
        sp.partition = prof.partitionOf(prof.defaultId) ?? sp.partition
      }
    }
    this._spaces.set(sp.id, sp)
    const list = this.normalSpaces().filter((x) => x.id !== sp.id)
    list.splice(Math.max(0, Math.min(backup.index, list.length)), 0, sp)
    list.forEach((x, i) => {
      if (x.order !== i || x.id === sp.id) {
        x.order = i
        this.markS(x)
      }
    })
    for (const f of backup.folders) {
      this._folders.set(f.id, clone(f))
      this.markF(this._folders.get(f.id)!)
    }
    for (const t of backup.tabs) {
      this._tabs.set(t.id, clone(t))
      this.markT(this._tabs.get(t.id)!)
    }
    if (backup.activeTabId && this._tabs.has(backup.activeTabId)) this._activeTabBySpace[sp.id] = backup.activeTabId
    this.closed.push(...backup.closed.map((t) => clone(t)))
    if (this.closed.length > CLOSED_STACK_LIMIT) this.closed.splice(0, this.closed.length - CLOSED_STACK_LIMIT)
    if (opts.activate ?? true) this.doActivateSpace(sp.id)
    this.emit()
    return clone(sp)
  }

  /** `ids` must be a permutation of all normal Space ids (the Inbox is not reorderable). */
  reorderSpaces(ids: ID[]): void {
    const all = this.normalSpaces().map((s) => s.id)
    if (ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((i) => all.includes(i))) {
      throw new ModelError('invalid_argument', 'reorderSpaces needs a permutation of all normal Space ids')
    }
    ids.forEach((sid, i) => {
      const s = this._spaces.get(sid)!
      if (s.order !== i) {
        s.order = i
        this.markS(s)
      }
    })
    this.emit()
  }

  /** Swap a normal Space with its neighbour (dir -1 = up/left, 1 = down/right). No-op at the ends. */
  moveSpace(id: ID, dir: 1 | -1): void {
    const s = this.needSpace(id)
    if (isBuiltIn(s)) throw new ModelError('invalid_argument', 'This Space cannot be reordered')
    const list = this.normalSpaces().map((x) => x.id)
    const i = list.indexOf(id)
    const j = i + (dir === 1 ? 1 : -1)
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j]!, list[i]!]
    this.reorderSpaces(list)
  }

  /** Every Space's remembered active tab (for the sidebar's swipe preview). */
  activeTabsBySpace(): Record<ID, ID> {
    const out: Record<ID, ID> = {}
    for (const [sid, tid] of Object.entries(this._activeTabBySpace)) if (tid && this._tabs.has(tid)) out[sid] = tid
    return out
  }

  /** The tab a Space shows when activated (its remembered active tab), or null. */
  activeTabOf(spaceId: ID): ID | null {
    const id = this._activeTabBySpace[spaceId]
    return id && this._tabs.has(id) ? id : null
  }

  activateSpace(id: ID): void {
    this.needSpace(id)
    this.doActivateSpace(id)
    this.emit()
  }

  /** Zero-based (⌘1 -> 0) over normal Spaces. Out of range is a no-op returning null. */
  activateSpaceByIndex(i: number): ID | null {
    const s = Number.isInteger(i) ? this.normalSpaces()[i] : undefined
    if (!s) return null
    this.doActivateSpace(s.id)
    this.emit()
    return s.id
  }

  /** Activate the next (1) or previous (-1) normal Space, no wrap. Returns its id or null at the end. */
  nextSpace(dir: 1 | -1): ID | null {
    const list = this.normalSpaces()
    const cur = list.findIndex((s) => s.id === this._activeSpaceId)
    // From the Inbox (or nothing) we sit "after" the last normal Space.
    const from = cur === -1 ? list.length : cur
    const s = list[from + (dir === 1 ? 1 : -1)]
    if (!s) return null
    this.doActivateSpace(s.id)
    this.emit()
    return s.id
  }

  private doActivateSpace(id: ID) {
    this.leaveQuickFor(id)
    const now = this.deps.now()
    const losing = this.activeTabId ? this._tabs.get(this.activeTabId) : undefined
    if (losing) this.stamp(losing, now)
    this._activeSpaceId = id
    let target = this._activeTabBySpace[id]
    if (!target || !this._tabs.has(target)) {
      delete this._activeTabBySpace[id]
      target = this.visualOrder(id)[0] as ID
      if (target) this._activeTabBySpace[id] = target
    }
    const gaining = target ? this._tabs.get(target) : undefined
    if (gaining) this.stamp(gaining, now)
  }

  // ---------------------------------------------------------------- tabs

  /** A new child goes first among its siblings; a new top-level tab goes per `tabs.newTabPosition`. */
  /**
   * `afterId`: with `parentId`, place the new subpage right after this sibling (a link opened from a subpage lands
   * just below it); otherwise subpages go first, directly under their parent.
   */
  createTab(input: { spaceId?: ID; url: string; parentId?: ID; afterId?: ID; activate?: boolean; intoFolder?: boolean }): Tab {
    let spaceId = input.spaceId ?? this._activeSpaceId
    let parentId: ID | null = null
    if (input.parentId) {
      const p = this.needTab(input.parentId)
      if (input.spaceId && input.spaceId !== p.spaceId) throw new ModelError('invalid_argument', 'Parent is in a different Space')
      spaceId = p.spaceId
      // A favorite's tab never has subpages: a link opened from it lands as a normal tab in the same Space.
      if (!p.favoriteId) {
        this.assertCanParent(p)
        parentId = p.id
      }
    }
    if (!spaceId) throw new ModelError('no_spaces', 'No Space to create a tab in')
    this.needSpace(spaceId)
    if (typeof input.url !== 'string') throw new ModelError('invalid_argument', 'url must be a string')
    const now = this.deps.now()
    const tab: Tab = {
      id: this.deps.newId(),
      spaceId,
      folderId: null,
      parentId,
      url: input.url,
      title: input.url,
      pinned: false,
      order: 0,
      createdAt: now,
      lastFocusedAt: now,
    }
    const atTop = this.deps.settings().tabs.newTabPosition === 'top'
    // SigmaOS-style folders: while a folder is "current" in this Space (just created, opened, or holding the tab
    // you're on), new tabs go into it.
    const into = !parentId && input.intoFolder !== false ? this.currentFolder(spaceId) : null
    if (parentId) {
      const after = input.afterId ? this._tabs.get(input.afterId) : undefined
      this.placeTab(tab, { kind: 'children', parentId }, after && after.parentId === parentId ? after.order + 1 : 0)
    } else if (into) {
      tab.folderId = into
      this.placeTab(tab, { kind: 'folder', folderId: into }, atTop ? 0 : Number.MAX_SAFE_INTEGER)
    } else {
      // A smart folder whose sites match takes it (only when no folder is current: that one was your choice).
      const smart = matchSmartFolder(input.url, [...this._folders.values()], spaceId)
      if (smart) {
        tab.folderId = smart
        this.placeTab(tab, { kind: 'folder', folderId: smart }, atTop ? 0 : Number.MAX_SAFE_INTEGER)
        if (input.activate ?? true) this.openFolder(smart)
      } else this.placeTab(tab, { kind: 'top', spaceId }, atTop ? 0 : Number.MAX_SAFE_INTEGER)
    }
    if (input.activate ?? true) this.doActivateTab(tab.id)
    this.emit()
    return clone(this._tabs.get(tab.id)!)
  }

  /**
   * Smart folders: a loose top-level tab (not locked, not a subpage, not a favorite, not snoozed) whose page now
   * matches one of its Space's smart folders moves to the end of that folder. Returns true when it moved.
   */
  private fileIntoSmartFolder(tab: Tab): boolean {
    if (tab.folderId || tab.parentId || tab.pinned || tab.favoriteId || tab.snoozedUntil !== undefined) return false
    const smart = matchSmartFolder(tab.url, [...this._folders.values()], tab.spaceId)
    if (!smart) return false
    const source = this.containerOf(tab)
    tab.folderId = smart
    this.placeTab(tab, { kind: 'folder', folderId: smart }, this.deps.settings().tabs.newTabPosition === 'top' ? 0 : Number.MAX_SAFE_INTEGER)
    this.renumberContainer(source)
    if (this._activeTabBySpace[tab.spaceId] === tab.id) this.openFolder(smart)
    return true
  }

  /** Expand a folder (so the tab you're on stays visible inside it). */
  private openFolder(id: ID): void {
    const f = this._folders.get(id)
    if (f?.collapsed) {
      f.collapsed = false
      this.markF(f)
    }
  }

  /** Make a folder smart (site rules; empty = a plain folder again). Matching loose tabs in its Space move in now. */
  setFolderRules(id: ID, rules: string[]): Folder {
    const f = this.needFolder(id)
    const clean = parseRules(rules.join('\n'))
    if (clean.length) f.rules = clean
    else delete f.rules
    this.markF(f)
    if (clean.length) for (const t of [...this._tabs.values()]) if (t.spaceId === f.spaceId) this.fileIntoSmartFolder(t)
    this.emit()
    return clone(f)
  }

  /** Switches Space if needed. Stamps lastFocusedAt on the tab losing focus and the one gaining it. */
  activateTab(id: ID): void {
    const t = this.needTab(id)
    if (t.snoozedUntil !== undefined) {
      this.unsnoozeTab(id, { activate: true })
      return
    }
    this.doActivateTab(id)
    this.emit()
  }

  private doActivateTab(id: ID) {
    const tab = this._tabs.get(id)!
    this.leaveQuickFor(tab.spaceId)
    const now = this.deps.now()
    const losing = this.activeTabId ? this._tabs.get(this.activeTabId) : undefined
    if (losing && losing.id !== id) this.stamp(losing, now)
    this._activeSpaceId = tab.spaceId
    this._activeTabBySpace[tab.spaceId] = id
    this.noteVisited(tab.spaceId, id)
    this.stamp(tab, now)
    // The tab you're on decides where new tabs go: inside a folder (or a subpage of a tab in one) → that folder.
    const home = tab.folderId ?? (tab.parentId ? (this._tabs.get(tab.parentId)?.folderId ?? null) : null)
    if (home) this._currentFolder[tab.spaceId] = home
    else delete this._currentFolder[tab.spaceId]
  }

  /** Per Space: the folder new tabs go into (in memory only). */
  private _currentFolder: Record<ID, ID> = {}
  /** The folder new tabs in this Space go into, or null (it must still exist and be open). */
  currentFolder(spaceId: ID): ID | null {
    const id = this._currentFolder[spaceId]
    const f = id ? this._folders.get(id) : undefined
    return f && f.spaceId === spaceId && !f.collapsed ? f.id : null
  }

  /**
   * Closes (Done) a tab and pushes it on the reopen stack; its children are promoted to top level
   * in its place. Locked tabs throw ModelError('locked'). If it was its Space's active tab, the next
   * tab becomes active (and is stamped) and is returned: next below in the visual list, else above,
   * else null. If it wasn't active, the Space's current active tab is returned unchanged.
   */
  closeTab(id: ID): ID | null {
    const tab = this.needTab(id)
    if (tab.pinned) throw new ModelError('locked', 'Tab is locked')
    if (tab.favoriteId) {
      // A favorite's tab only goes to sleep: no reopen-stack entry, the favorite keeps its tile.
      this.removeTabs([id])
      return this._activeTabBySpace[tab.spaceId] ?? null
    }
    const wasActive = this._activeTabBySpace[tab.spaceId] === id
    const next = wasActive ? this.neighborOf(tab) : (this._activeTabBySpace[tab.spaceId] ?? null)
    this.closed.push(clone(tab))
    if (this.closed.length > CLOSED_STACK_LIMIT) this.closed.shift()
    this.detachTab(tab)
    if (wasActive) {
      if (next) {
        this._activeTabBySpace[tab.spaceId] = next
        const n = this._tabs.get(next)
        if (n) this.stamp(n, this.deps.now())
      } else delete this._activeTabBySpace[tab.spaceId]
    }
    this.emit()
    return next
  }

  /**
   * Snooze: hide the tab until `until` (epoch ms). Locked tabs throw ModelError('locked'). Children
   * are promoted like on close. If it was active, the next tab becomes active (returned, as closeTab).
   */
  snoozeTab(id: ID, until: number): ID | null {
    const tab = this.needTab(id)
    if (tab.pinned) throw new ModelError('locked', 'Tab is locked')
    if (tab.favoriteId) throw new ModelError('locked', 'A favorite cannot be snoozed')
    if (!Number.isFinite(until)) throw new ModelError('invalid_argument', 'until must be a number')
    if (tab.snoozedUntil !== undefined) {
      tab.snoozedUntil = until
      this.markT(tab)
      this.emit()
      return this._activeTabBySpace[tab.spaceId] ?? null
    }
    const wasActive = this._activeTabBySpace[tab.spaceId] === id
    const next = wasActive ? this.neighborOf(tab) : (this._activeTabBySpace[tab.spaceId] ?? null)
    if (this.hasChildren(id)) this.promoteChildren(tab)
    const source = this.containerOf(tab)
    tab.snoozedUntil = until
    tab.parentId = null
    tab.folderId = null
    delete tab.collapsed
    this.markT(tab)
    this.renumberContainer(source)
    if (wasActive) {
      if (next) {
        this._activeTabBySpace[tab.spaceId] = next
        const n = this._tabs.get(next)
        if (n) this.stamp(n, this.deps.now())
      } else delete this._activeTabBySpace[tab.spaceId]
    }
    this.emit()
    return next
  }

  /** Wake a snoozed tab: top of its Space's top level, fresh focus stamp; optionally activate. No-op if not snoozed. */
  unsnoozeTab(id: ID, opts: { activate?: boolean } = {}): Tab {
    const tab = this.needTab(id)
    if (tab.snoozedUntil !== undefined) {
      delete tab.snoozedUntil
      tab.lastFocusedAt = this.deps.now()
      this.placeTab(tab, { kind: 'top', spaceId: tab.spaceId }, 0)
    }
    if (opts.activate) this.doActivateTab(id)
    this.emit()
    return clone(tab)
  }

  /** Ids of snoozed tabs whose wake time is <= now, soonest first. */
  dueSnoozed(now: number = this.deps.now()): ID[] {
    return this.snoozedTabs.filter((t) => t.snoozedUntil! <= now).map((t) => t.id)
  }

  /** Re-creates the most recently closed tab (same id), activates it, returns it; null if none. Restores its parent when that still exists. */
  reopenClosedTab(): Tab | null {
    const t = this.closed.pop()
    if (!t) return null
    const spaceId = this._spaces.has(t.spaceId) ? t.spaceId : this._activeSpaceId
    if (!spaceId) return null
    const sameSpace = spaceId === t.spaceId
    const parent = t.parentId ? this._tabs.get(t.parentId) : undefined
    const parentOk = sameSpace && !t.pinned && !!parent && !parent.parentId && parent.spaceId === spaceId
    const folder = t.folderId ? this._folders.get(t.folderId) : undefined
    const folderOk = sameSpace && !t.pinned && !parentOk && !!folder && folder.spaceId === spaceId
    const tab: Tab = { ...t, spaceId, folderId: folderOk ? t.folderId : null, parentId: parentOk ? t.parentId : null }
    delete tab.collapsed // its children were promoted when it closed
    if (!sameSpace) {
      tab.pinned = false
      delete tab.pinnedUrl
    }
    tab.lastFocusedAt = this.deps.now()
    const target: Container = tab.pinned
      ? { kind: 'pinned', spaceId }
      : tab.parentId
        ? { kind: 'children', parentId: tab.parentId }
        : tab.folderId
          ? { kind: 'folder', folderId: tab.folderId }
          : { kind: 'top', spaceId }
    const sameContainer = sameSpace && (parentOk || !t.parentId) && (folderOk || !t.folderId)
    this.placeTab(tab, target, sameContainer ? t.order : 0)
    this.doActivateTab(tab.id)
    this.emit()
    return clone(this._tabs.get(tab.id)!)
  }

  updateTabMeta(id: ID, patch: TabMetaPatch): Tab {
    const tab = this.needTab(id)
    let changed = false
    for (const key of ['url', 'title', 'faviconUrl', 'navHistory', 'zoom'] as const) {
      if (!(key in patch) || patch[key] === undefined) continue
      if (JSON.stringify(tab[key]) === JSON.stringify(patch[key])) continue
      ;(tab as unknown as Record<string, unknown>)[key] = clone(patch[key])
      changed = true
    }
    if (changed) {
      this.markT(tab)
      if ('url' in patch) this.fileIntoSmartFolder(tab)
      this.emit()
    }
    return clone(tab)
  }

  /** User rename. Trimmed; empty or null clears it. */
  renameTab(id: ID, customTitle: string | null): Tab {
    const tab = this.needTab(id)
    const v = typeof customTitle === 'string' ? customTitle.trim() : ''
    if (v) {
      if (tab.customTitle !== v) {
        tab.customTitle = v
        this.markT(tab)
      }
    } else if (tab.customTitle !== undefined) {
      delete tab.customTitle
      this.markT(tab)
    }
    this.emit()
    return clone(tab)
  }

  // ------------------------------------------------------------ ordering

  moveTab(id: ID, opts: MoveTabOptions): void {
    const tab = this.needTab(id)
    if (!Number.isFinite(opts.index) && opts.index !== Number.MAX_SAFE_INTEGER) {
      throw new ModelError('invalid_argument', 'index must be a number')
    }
    if (tab.favoriteId) throw new ModelError('locked', 'A favorite lives in the Favorites grid')
    const targetSpaceId = opts.spaceId ?? tab.spaceId
    this.needSpace(targetSpaceId)
    const sameSpace = targetSpaceId === tab.spaceId
    const pinned = opts.pinned ?? tab.pinned
    let parentId: ID | null
    if (pinned) {
      if (opts.parentId) throw new ModelError('invalid_argument', 'Locked tabs cannot be subpages')
      parentId = null
    } else if (opts.parentId !== undefined) parentId = opts.parentId
    else parentId = sameSpace && !tab.pinned ? tab.parentId : null
    let folderId: ID | null
    if (pinned || parentId) {
      if (opts.folderId) throw new ModelError('invalid_argument', 'Only loose tabs can go in a folder')
      folderId = null
    } else if (opts.folderId !== undefined) folderId = opts.folderId
    else folderId = sameSpace && !tab.pinned && !tab.parentId ? tab.folderId : null
    if (folderId) {
      const f = this.needFolder(folderId)
      if (f.spaceId !== targetSpaceId) throw new ModelError('invalid_argument', 'Folder is in a different Space')
    }
    if (parentId) {
      if (parentId === tab.id) throw new ModelError('invalid_argument', 'A tab cannot be its own parent')
      const p = this.needTab(parentId)
      if (p.spaceId !== targetSpaceId) throw new ModelError('invalid_argument', 'Parent is in a different Space')
      this.assertCanParent(p)
      if (this.hasChildren(tab.id)) throw new ModelError('invalid_argument', 'A tab with subpages cannot become a subpage')
    }

    const source = this.containerOf(tab)
    const oldSpaceId = tab.spaceId
    if (!sameSpace && this._activeTabBySpace[oldSpaceId] === id) {
      const n = this.neighborOf(tab)
      if (n) this._activeTabBySpace[oldSpaceId] = n
      else delete this._activeTabBySpace[oldSpaceId]
    }
    // A parent that leaves the Space hands its children to the top level in its place; locking or
    // unlocking it in place keeps them (a locked row may have subpages).
    const staysTopLevelHere = !parentId && sameSpace
    if (!staysTopLevelHere && this.hasChildren(tab.id)) this.promoteChildren(tab)

    tab.spaceId = targetSpaceId
    tab.parentId = parentId
    tab.folderId = folderId
    if (pinned && !tab.pinned) tab.pinnedUrl = tab.url
    if (!pinned) delete tab.pinnedUrl
    if (pinned) delete tab.collapsed
    tab.pinned = pinned
    this.markT(tab)
    this.renumberContainer(source)
    this.placeTab(tab, this.containerOf(tab), opts.index)
    this.emit()
  }

  /** Make the tab the last child of the visually previous top-level tab. Throws when impossible. */
  indent(id: ID): void {
    const tab = this.needTab(id)
    if (tab.pinned) throw new ModelError('locked', 'Locked tabs cannot be subpages')
    if (tab.parentId) throw new ModelError('invalid_argument', 'Already a subpage')
    if (this.hasChildren(id)) throw new ModelError('invalid_argument', 'A tab with subpages cannot become a subpage')
    // The previous sibling in its own container (the top level also holds folders, which can't be parents).
    const siblings = this.containerItems(this.containerOf(tab))
    const prev = siblings[siblings.findIndex((t) => t.id === id) - 1]
    if (!prev || isFolder(prev)) throw new ModelError('invalid_argument', 'No previous tab to nest under')
    this.moveTab(id, { parentId: prev.id, index: Number.MAX_SAFE_INTEGER })
  }

  /** Make a subpage a top-level tab right after its old parent. Throws if it isn't a subpage. */
  outdent(id: ID): void {
    const tab = this.needTab(id)
    if (!tab.parentId) throw new ModelError('invalid_argument', 'Not a subpage')
    const parent = this.needTab(tab.parentId)
    this.moveTab(id, { parentId: null, folderId: parent.folderId, index: parent.order + 1 })
  }

  setCollapsed(id: ID, collapsed: boolean): void {
    const tab = this.needTab(id)
    if (!!tab.collapsed === collapsed) return
    if (collapsed) tab.collapsed = true
    else delete tab.collapsed
    this.markT(tab)
    this.emit()
  }

  /** Appends to the end of the locked grid. */
  pinTab(id: ID): void {
    const tab = this.needTab(id)
    if (tab.pinned) return
    this.moveTab(id, { pinned: true, index: Number.MAX_SAFE_INTEGER })
  }

  /** Moves to the top of the top level. */
  unpinTab(id: ID): void {
    const tab = this.needTab(id)
    if (!tab.pinned) return
    this.moveTab(id, { pinned: false, parentId: null, index: 0 })
  }

  lockTab(id: ID): void {
    this.pinTab(id)
  }
  unlockTab(id: ID): void {
    this.unpinTab(id)
  }

  /** Top of the target Space's top level (locked tabs: end of its locked grid). Keeps locked state. */
  moveToSpace(tabId: ID, spaceId: ID): void {
    const tab = this.needTab(tabId)
    this.needSpace(spaceId)
    if (tab.pinned) {
      if (tab.spaceId === spaceId) return
      this.moveTab(tabId, { spaceId, index: Number.MAX_SAFE_INTEGER })
    } else this.moveTab(tabId, { spaceId, parentId: null, index: 0 })
  }

  /** Resets a locked tab's url to its pinnedUrl and returns it (caller loads it). */
  returnHome(id: ID): string {
    const tab = this.needTab(id)
    if (!tab.pinned || !tab.pinnedUrl) throw new ModelError('invalid_argument', 'Tab is not locked')
    if (tab.url !== tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
      this.markT(tab)
      this.emit()
    }
    return tab.pinnedUrl
  }

  /** True when a locked tab's origin+path differ from its pinnedUrl. */
  isAwayFromHome(tab: Pick<Tab, 'pinned' | 'pinnedUrl' | 'url'>): boolean {
    return isAwayFromHome(tab)
  }

  // ---------------------------------------------------------- favorites

  /** The open tab belonging to a favorite (any Space), if any. */
  favoriteTab(favoriteId: ID): Tab | undefined {
    for (const t of this._tabs.values()) if (t.favoriteId === favoriteId) return t
    return undefined
  }

  /**
   * Turn an open tab into a favorite's tab: it leaves its container (locked grid, folder, parent, top level;
   * its subpages go to the top level in its place) and is never ordered again.
   */
  adoptAsFavorite(tabId: ID, favoriteId: ID): void {
    const tab = this.needTab(tabId)
    if (tab.favoriteId === favoriteId) return
    if (tab.favoriteId) throw new ModelError('invalid_argument', 'Already a favorite')
    if (tab.snoozedUntil !== undefined) throw new ModelError('invalid_argument', 'Snoozed tabs cannot be favorites')
    if (this.favoriteTab(favoriteId)) throw new ModelError('invalid_argument', 'That favorite already has a tab')
    const source = this.containerOf(tab)
    if (this.hasChildren(tabId)) this.promoteChildren(tab)
    tab.pinned = false
    delete tab.pinnedUrl
    delete tab.collapsed
    tab.parentId = null
    tab.folderId = null
    tab.favoriteId = favoriteId
    tab.order = 0
    this.markT(tab)
    this.renumberContainer(source)
    this.emit()
  }

  /** A favorite's tab becomes an ordinary tab again (top of the top level of its Space). */
  releaseFavoriteTab(tabId: ID): void {
    const tab = this._tabs.get(tabId)
    if (!tab?.favoriteId) return
    delete tab.favoriteId
    this.placeTab(tab, { kind: 'top', spaceId: tab.spaceId }, 0)
    this.emit()
  }

  /** Open a new tab for a favorite in `spaceId` (not placed in any ordering). */
  createFavoriteTab(input: { spaceId?: ID; url: string; favoriteId: ID; activate?: boolean }): Tab {
    const spaceId = input.spaceId ?? this._activeSpaceId
    if (!spaceId) throw new ModelError('no_spaces', 'No Space to create a tab in')
    this.needSpace(spaceId)
    if (this.favoriteTab(input.favoriteId)) throw new ModelError('invalid_argument', 'That favorite already has a tab')
    const now = this.deps.now()
    const tab: Tab = {
      id: this.deps.newId(),
      spaceId,
      folderId: null,
      parentId: null,
      favoriteId: input.favoriteId,
      url: input.url,
      title: input.url,
      pinned: false,
      order: 0,
      createdAt: now,
      lastFocusedAt: now,
    }
    this._tabs.set(tab.id, tab)
    this.markT(tab)
    if (input.activate ?? true) this.doActivateTab(tab.id)
    this.emit()
    return clone(tab)
  }

  /**
   * A favorite's tab follows you: move it into `spaceId` (same profile, so same session) before it is activated.
   * Fixes the old Space's active tab.
   */
  moveFavoriteTabToSpace(tabId: ID, spaceId: ID): void {
    const tab = this.needTab(tabId)
    if (!tab.favoriteId) throw new ModelError('invalid_argument', 'Not a favorite tab')
    this.needSpace(spaceId)
    if (tab.spaceId === spaceId) return
    const old = tab.spaceId
    if (this._activeTabBySpace[old] === tabId) {
      tab.spaceId = spaceId // so visualOrder(old) can't include it
      const first = this.visualOrder(old)[0]
      if (first) this._activeTabBySpace[old] = first
      else delete this._activeTabBySpace[old]
    }
    tab.spaceId = spaceId
    this.markT(tab)
    this.emit()
  }

  /** Same URL, right below the original in the same folder / parent (a locked original: top of the Space). Activated. */
  duplicateTab(id: ID): Tab {
    const src = this.needTab(id)
    const now = this.deps.now()
    const inPlace = !src.pinned && src.snoozedUntil === undefined
    const tab: Tab = {
      id: this.deps.newId(),
      spaceId: src.spaceId,
      folderId: inPlace ? src.folderId : null,
      parentId: inPlace ? src.parentId : null,
      url: src.url,
      title: src.title,
      pinned: false,
      order: 0,
      createdAt: now,
      lastFocusedAt: now,
    }
    if (src.faviconUrl !== undefined) tab.faviconUrl = src.faviconUrl
    if (src.customTitle !== undefined) tab.customTitle = src.customTitle
    if (src.zoom !== undefined) tab.zoom = src.zoom
    const c = this.containerOf(tab)
    this.placeTab(tab, c, inPlace ? src.order + 1 : 0)
    this.doActivateTab(tab.id)
    this.emit()
    return clone(this._tabs.get(tab.id)!)
  }

  // ------------------------------------------------------------- folders

  /**
   * New folder in a Space (default: the first tab's Space, else the active one). `tabIds` are moved
   * in, in the given order: only loose top-level, unlocked, unsnoozed tabs of that Space qualify
   * (locked tabs and subpages are skipped; a parent's subpages follow it). The folder takes `index`
   * among the top-level items, else the slot of the first tab it swallowed, else the top.
   */
  createFolder(input: { spaceId?: ID; name?: string; tabIds?: ID[]; index?: number; group?: boolean; color?: string } = {}): Folder {
    const first = input.tabIds?.map((id) => this._tabs.get(id)).find((t): t is Tab => !!t)
    const spaceId = input.spaceId ?? first?.spaceId ?? this._activeSpaceId
    if (!spaceId) throw new ModelError('no_spaces', 'No Space to create a folder in')
    this.needSpace(spaceId)
    const members: Tab[] = []
    for (const id of new Set(input.tabIds ?? [])) {
      const t = this._tabs.get(id)
      if (t && t.spaceId === spaceId && !t.pinned && !t.parentId && t.snoozedUntil === undefined) members.push(t)
    }
    const seq = this.topSequence(spaceId)
    let at = input.index
    if (at === undefined) {
      const slots = members.map((t) => seq.findIndex((x) => (t.folderId ? x.id === t.folderId : x.id === t.id))).filter((i) => i >= 0)
      at = slots.length ? Math.min(...slots) : 0
    }
    // A tab group may stay unnamed (its chip is then a coloured dot) and takes the first colour not in use in its Space.
    const used = new Set([...this._folders.values()].filter((x) => x.spaceId === spaceId).map((x) => x.color))
    const color = input.color && HEX_COLOR.test(input.color) ? input.color : input.group ? (SPACE_PALETTE.find((c) => !used.has(c)) ?? SPACE_PALETTE[0]!) : undefined
    const f: Folder = {
      id: this.deps.newId(),
      spaceId,
      name: input.name?.trim() || (input.group ? '' : DEFAULT_FOLDER_NAME),
      collapsed: false,
      order: 0,
      ...(input.group ? { group: true } : {}),
      ...(color ? { color } : {}),
    }
    const sources = new Set<string>()
    for (const t of members) {
      sources.add(t.folderId ?? '')
      t.folderId = f.id
      this.markT(t)
    }
    // Tabs left their old containers: close the gaps, then drop the folder into the top level.
    for (const src of sources) if (src) this.renumberContainer({ kind: 'folder', folderId: src })
    this._folders.set(f.id, f)
    const list = this.topSequence(spaceId).filter((x) => x.id !== f.id)
    list.splice(Math.max(0, Math.min(Math.floor(at), list.length)), 0, f)
    this.markF(f)
    this.setOrders(list)
    this.setOrders(members) // given order inside the folder
    this._currentFolder[spaceId] = f.id // a new folder is where the next tabs go
    this.emit()
    return clone(f)
  }

  renameFolder(id: ID, name: string): Folder {
    const f = this.needFolder(id)
    // A tab group may be unnamed (a coloured dot); a saved folder needs a name.
    f.name = f.group && !name.trim() ? '' : this.cleanName(name, 'Folder name')
    this.markF(f)
    this.emit()
    return clone(f)
  }

  /** Colour a folder or group, or turn a group into a saved folder (and back). An unnamed group saved as a folder gets the default name. */
  setFolderStyle(id: ID, style: { color?: string | null; group?: boolean }): Folder {
    const f = this.needFolder(id)
    if (style.color !== undefined) {
      if (style.color && HEX_COLOR.test(style.color)) f.color = style.color
      else delete f.color
    }
    if (style.group !== undefined) {
      if (style.group) f.group = true
      else {
        delete f.group
        if (!f.name) f.name = DEFAULT_FOLDER_NAME
      }
    }
    this.markF(f)
    this.emit()
    return clone(f)
  }

  setFolderCollapsed(id: ID, collapsed: boolean): void {
    const f = this.needFolder(id)
    if (f.collapsed === collapsed) return
    f.collapsed = collapsed
    // Opening a folder makes it the current one; closing it ends that.
    if (!collapsed) this._currentFolder[f.spaceId] = f.id
    else if (this._currentFolder[f.spaceId] === f.id) delete this._currentFolder[f.spaceId]
    this.markF(f)
    this.emit()
  }

  /** Ids of the tabs a folder holds including their subpages (what "delete and close its tabs" archives). */
  folderTabIds(id: ID): ID[] {
    this.needFolder(id)
    return this.tabItems({ kind: 'folder', folderId: id }).flatMap((t) => [t.id, ...this.childrenOf(t.id)])
  }

  /** Deletes a folder; its tabs take its place in the top level, in order. */
  deleteFolder(id: ID): void {
    const f = this.needFolder(id)
    const members = this.tabItems({ kind: 'folder', folderId: id })
    const seq = this.topSequence(f.spaceId)
    const at = seq.findIndex((x) => x.id === id)
    this._folders.delete(id)
    this.upF.delete(id)
    this.delF.add(id)
    for (const t of members) {
      t.folderId = null
      this.markT(t)
    }
    seq.splice(at, 1, ...members)
    this.setOrders(seq)
    this.emit()
  }

  /** Reposition a folder in its Space's top level (or move it, with its tabs, to another Space). */
  moveFolder(id: ID, opts: { spaceId?: ID; index: number }): void {
    const f = this.needFolder(id)
    const target = opts.spaceId ?? f.spaceId
    this.needSpace(target)
    if (target !== f.spaceId) {
      const old = f.spaceId
      const moved = this.tabItems({ kind: 'folder', folderId: id }).flatMap((t) => [t, ...this.tabItems({ kind: 'children', parentId: t.id })])
      const movedIds = new Set(moved.map((t) => t.id))
      if (this._activeTabBySpace[old] && movedIds.has(this._activeTabBySpace[old]!)) delete this._activeTabBySpace[old]
      f.spaceId = target
      for (const t of moved) {
        t.spaceId = target
        this.markT(t)
      }
      this.renumberContainer({ kind: 'top', spaceId: old })
      if (!this._activeTabBySpace[old]) {
        const next = this.visualOrder(old)[0]
        if (next) this._activeTabBySpace[old] = next
      }
    }
    const list = this.topSequence(target).filter((x) => x.id !== id)
    list.splice(Math.max(0, Math.min(Math.floor(opts.index), list.length)), 0, f)
    this.markF(f)
    this.setOrders(list)
    this.emit()
  }

  // ------------------------------------------- archive / restore support

  /**
   * Removes tabs without touching the reopen stack (used by archiving). Children of removed
   * parents are promoted to top level. Fixes the active-tab map. Returns the removed tabs
   * (copies). Unknown ids are ignored.
   */
  removeTabs(ids: ID[]): Tab[] {
    const removed: Tab[] = []
    for (const id of ids) {
      const tab = this._tabs.get(id)
      if (!tab) continue
      removed.push(clone(tab))
      if (this._activeTabBySpace[tab.spaceId] === id) {
        const n = this.neighborOf(tab)
        if (n) this._activeTabBySpace[tab.spaceId] = n
        else delete this._activeTabBySpace[tab.spaceId]
      }
      this.detachTab(tab)
    }
    if (removed.length) this.emit()
    return removed
  }

  /** Brings an archived tab back (same id) at the top of its Space's top level, as freshly focused. Not activated. */
  restoreArchived(a: { id: ID; spaceId: ID; url: string; title: string; faviconUrl?: string; parentId?: ID | null }): Tab {
    if (this._tabs.has(a.id)) throw new ModelError('invalid_argument', 'Tab already exists')
    const spaceId = this._spaces.has(a.spaceId) ? a.spaceId : this._activeSpaceId
    if (!spaceId) throw new ModelError('no_spaces', 'No Space to restore into')
    const now = this.deps.now()
    const tab: Tab = {
      id: a.id,
      spaceId,
      folderId: null,
      parentId: null,
      url: a.url,
      title: a.title,
      pinned: false,
      order: 0,
      createdAt: now,
      lastFocusedAt: now,
    }
    if (a.faviconUrl !== undefined) tab.faviconUrl = a.faviconUrl
    // Back under the old parent (as its last child) when it still exists here, unlocked and top-level.
    const parent = a.parentId ? this._tabs.get(a.parentId) : undefined
    if (parent && parent.spaceId === spaceId && !parent.parentId && parent.snoozedUntil === undefined) {
      tab.parentId = parent.id
      this.placeTab(tab, { kind: 'children', parentId: parent.id }, Number.MAX_SAFE_INTEGER)
      this.emit()
      return clone(tab)
    }
    this.placeTab(tab, { kind: 'top', spaceId }, 0)
    this.emit()
    return clone(tab)
  }

  /** Persist new lastFocusedAt values (used after `adjustForClosedTime`). */
  applyLastFocused(tabs: Pick<Tab, 'id' | 'lastFocusedAt'>[]): void {
    let any = false
    for (const u of tabs) {
      const t = this._tabs.get(u.id)
      if (t && t.lastFocusedAt !== u.lastFocusedAt) {
        t.lastFocusedAt = u.lastFocusedAt
        this.markT(t)
        any = true
      }
    }
    if (any) this.emit()
  }

  // ------------------------------------------------------------ internals

  private stamp(tab: Tab, now: number) {
    tab.lastFocusedAt = now
    this.markT(tab)
  }

  private sortedSpaces(): Space[] {
    return [...this._spaces.values()].sort(
      (a, b) => rank(a) - rank(b) || a.order - b.order || a.createdAt - b.createdAt,
    )
  }
  /** User Spaces in order: what ⌘1–9, Space order and the Space lists show. */
  private normalSpaces(): Space[] {
    return this.sortedSpaces().filter((s) => !isBuiltIn(s))
  }

  private needSpace(id: ID): Space {
    const s = this._spaces.get(id)
    if (!s) throw new ModelError('space_not_found', `Unknown Space: ${id}`)
    return s
  }
  private needFolder(id: ID): Folder {
    const f = this._folders.get(id)
    if (!f) throw new ModelError('folder_not_found', `Unknown folder: ${id}`)
    return f
  }
  private needTab(id: ID): Tab {
    const t = this._tabs.get(id)
    if (!t) throw new ModelError('tab_not_found', `Unknown tab: ${id}`)
    return t
  }
  private cleanName(name: unknown, what: string): string {
    const n = typeof name === 'string' ? name.trim() : ''
    if (!n) throw new ModelError('invalid_argument', `${what} cannot be empty`)
    return n
  }

  /** A parent must be top-level (depth <= 2); locked parents are fine. */
  private assertCanParent(p: Tab) {
    if (p.parentId) throw new ModelError('invalid_argument', 'Subpages cannot have subpages')
  }

  private hasChildren(id: ID): boolean {
    for (const t of this._tabs.values()) if (t.parentId === id && t.snoozedUntil === undefined) return true
    return false
  }

  private containerOf(tab: Tab): Container {
    if (tab.pinned) return { kind: 'pinned', spaceId: tab.spaceId }
    if (tab.parentId) return { kind: 'children', parentId: tab.parentId }
    if (tab.folderId) return { kind: 'folder', folderId: tab.folderId }
    return { kind: 'top', spaceId: tab.spaceId }
  }

  /** Tabs of a container sorted by order (ties broken by creation for determinism). */
  private tabItems(c: Container): Tab[] {
    const out: Tab[] = []
    for (const t of this._tabs.values()) {
      if (t.snoozedUntil !== undefined) continue // snoozed tabs are in no container
      if (t.favoriteId) continue // a favorite's tab lives in the Favorites grid, in no ordering
      const inC =
        c.kind === 'pinned'
          ? t.pinned && t.spaceId === c.spaceId
          : c.kind === 'children'
            ? !t.pinned && t.parentId === c.parentId
            : c.kind === 'folder'
              ? !t.pinned && !t.parentId && t.folderId === c.folderId
              : !t.pinned && !t.parentId && !t.folderId && t.spaceId === c.spaceId // loose tabs only
      if (inC) out.push(t)
    }
    return out.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  }

  /** A Space's top level: loose tabs and folders in one sequence (folders first on equal order). */
  private topSequence(spaceId: ID): TopItem[] {
    const folders = [...this._folders.values()].filter((f) => f.spaceId === spaceId)
    return [...this.tabItems({ kind: 'top', spaceId }), ...folders].sort(
      (a, b) => a.order - b.order || Number(isFolder(b)) - Number(isFolder(a)) || (a.id < b.id ? -1 : 1),
    )
  }

  /** Items of a container in display order; the top level includes folders. */
  private containerItems(c: Container): TopItem[] {
    return c.kind === 'top' ? this.topSequence(c.spaceId) : this.tabItems(c)
  }

  private setOrders(list: TopItem[]) {
    list.forEach((x, i) => {
      if (x.order === i) return
      x.order = i
      if (isFolder(x)) this.markF(x)
      else this.markT(x)
    })
  }

  private renumberContainer(c: Container) {
    this.setOrders(this.containerItems(c))
  }

  /** Insert `tab` (fields already set) at `index` in `c`, keeping orders dense. Adds to the map if new. */
  private placeTab(tab: Tab, c: Container, index: number) {
    this._tabs.set(tab.id, tab)
    const list = this.containerItems(c).filter((t) => t.id !== tab.id)
    const at = Math.max(0, Math.min(Math.floor(index), list.length))
    list.splice(at, 0, tab)
    this.markT(tab)
    this.setOrders(list)
  }

  /** Children take the parent's slot in the top level, keeping their order. The parent itself is left untouched. */
  private promoteChildren(parent: Tab) {
    const kids = this.tabItems({ kind: 'children', parentId: parent.id })
    if (!kids.length) return
    // They stay where the parent is: in its folder, or at the top level.
    const top = this.containerItems(parent.folderId ? { kind: 'folder', folderId: parent.folderId } : { kind: 'top', spaceId: parent.spaceId })
    const at = top.findIndex((t) => t.id === parent.id)
    for (const k of kids) {
      k.parentId = null
      k.folderId = parent.folderId
      this.markT(k)
    }
    if (at >= 0) top.splice(at, 1, ...kids)
    else top.push(...kids)
    this.setOrders(top)
  }

  private detachTab(tab: Tab) {
    if (this.hasChildren(tab.id)) this.promoteChildren(tab)
    const c = this.containerOf(tab)
    this._tabs.delete(tab.id)
    this.upT.delete(tab.id)
    this.delT.add(tab.id)
    this.renumberContainer(c)
  }

  /** Per Space, tabs in the order you were last on them (most recent last; in memory only). */
  private readonly _visited: Record<ID, ID[]> = {}
  private noteVisited(spaceId: ID, id: ID): void {
    const list = (this._visited[spaceId] ??= [])
    const i = list.indexOf(id)
    if (i >= 0) list.splice(i, 1)
    list.push(id)
    if (list.length > VISITED_LIMIT) list.splice(0, list.length - VISITED_LIMIT)
  }

  /**
   * The tab to show when `tab` (the active one) goes away: the tab you were on before it (most recent first, still
   * in the Space and not hidden in a collapsed parent or folder); with no such history, next below in the visual
   * list, else above, else null.
   */
  private neighborOf(tab: Tab): ID | null {
    const list = this.reachableFrom(tab)
    const reachable = new Set(list)
    const visited = this._visited[tab.spaceId] ?? []
    for (let i = visited.length - 1; i >= 0; i--) {
      const id = visited[i]!
      if (id !== tab.id && reachable.has(id)) return id
    }
    const i = list.indexOf(tab.id)
    return list[i + 1] ?? list[i - 1] ?? null
  }

  /** The Space's visual list as seen from `tab`: children hidden under collapsed parents (and collapsed folders) are skipped. */
  private reachableFrom(tab: Tab): ID[] {
    const folderOf = (t: Tab) => (t.parentId ? this._tabs.get(t.parentId)?.folderId : t.folderId) ?? null
    const myFolder = folderOf(tab)
    return this.visualOrder(tab.spaceId, { includeCollapsed: true }).filter((id) => {
      if (id === tab.id) return true
      const t = this._tabs.get(id)!
      const f = folderOf(t)
      if (f && f !== myFolder && this._folders.get(f)?.collapsed) return false
      if (!t.parentId || t.parentId === tab.parentId || t.parentId === tab.id) return true
      return !this._tabs.get(t.parentId)?.collapsed
    })
  }
}

export function isAwayFromHome(tab: Pick<Tab, 'pinned' | 'pinnedUrl' | 'url'>): boolean {
  if (!tab.pinned || !tab.pinnedUrl) return false
  const key = (u: string) => {
    try {
      const p = new URL(u)
      return p.origin + (p.pathname.length > 1 ? p.pathname.replace(/\/+$/, '') : '')
    } catch {
      return u
    }
  }
  return key(tab.url) !== key(tab.pinnedUrl)
}
