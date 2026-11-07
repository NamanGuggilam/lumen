/**
 * Pure, Electron-free domain model for Spaces and tabs-as-tasks.
 *
 * ORDERING DESIGN (read this first)
 * Every tab lives in exactly one container, and `order` is dense 0..n-1 inside it:
 *   - locked grid   (tab.pinned)                         -> per Space
 *   - top level     (!pinned && parentId === null)       -> per Space (loose tabs and parents)
 *   - subpages      (parentId === parent.id)             -> per parent
 * Subpages replace folders: max depth 2 (a child's parent has no parent), locked tabs are never
 * parents or children. Display (`visualOrder`): locked grid, then the top level depth-first,
 * skipping the children of collapsed parents. Legacy folders no longer exist in the model.
 */
import type { Folder, ID, Space, Tab } from '../../shared/model'
import { SEED_SPACES } from '../../shared/model'
import type { Settings } from '../../shared/settings'
import { ModelError } from './errors'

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
  /** @deprecated Folders were migrated to subpages; ignored. */
  folders?: Folder[]
  tabs?: Tab[]
  activeSpaceId?: ID | null
  activeTabBySpace?: Record<ID, ID>
  /** Persisted Done/closed stack (oldest first, newest last). */
  closedStack?: Tab[]
}

export interface ChangeBatch {
  /** `folders` is always empty (kept so storage code keeps its shape). */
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
  /** Final position among the destination siblings, or in the locked grid (clamped). */
  index: number
}

type Container =
  | { kind: 'pinned'; spaceId: ID }
  | { kind: 'top'; spaceId: ID }
  | { kind: 'children'; parentId: ID }

const HEX = /^#[0-9a-fA-F]{6}$/

const clone = <T>(v: T): T => structuredClone(v)

const isInbox = (s: Space) => s.kind === 'inbox'

export class BrowserModel {
  private readonly _spaces = new Map<ID, Space>()
  private readonly _tabs = new Map<ID, Tab>()
  private _activeSpaceId: ID | null = null
  private _activeTabBySpace: Record<ID, ID> = {}
  private closed: Tab[] = []

  private upS = new Set<ID>()
  private upT = new Set<ID>()
  private delS = new Set<ID>()
  private delT = new Set<ID>()
  private listeners = new Set<() => void>()

  private readonly deps: ModelDeps

  constructor(init: ModelInit, deps: ModelDeps) {
    this.deps = deps
    for (const s of init.spaces ?? []) this._spaces.set(s.id, clone(s))
    for (const t of init.tabs ?? []) this._tabs.set(t.id, clone(t))
    const first = this.normalSpaces()[0] ?? this.sortedSpaces()[0]
    this._activeSpaceId =
      init.activeSpaceId && this._spaces.has(init.activeSpaceId) ? init.activeSpaceId : (first?.id ?? null)
    for (const [sid, tid] of Object.entries(init.activeTabBySpace ?? {})) {
      const t = this._tabs.get(tid)
      if (t && t.spaceId === sid && this._spaces.has(sid)) this._activeTabBySpace[sid] = tid
    }
    this.closed = (init.closedStack ?? []).slice(-CLOSED_STACK_LIMIT).map((t) => clone(t))
  }

  // ---------------------------------------------------------------- reads

  /** All Spaces: normal ones by order, the Inbox last. Objects are live: treat as read-only. */
  get spaces(): readonly Space[] {
    return this.sortedSpaces()
  }
  /** @deprecated Folders were replaced by subpages; always empty. */
  get folders(): readonly Folder[] {
    return []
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
    for (const t of this.tabItems({ kind: 'pinned', spaceId })) out.push(t.id)
    for (const t of this.tabItems({ kind: 'top', spaceId })) {
      out.push(t.id)
      if (t.collapsed && !opts.includeCollapsed) continue
      for (const c of this.tabItems({ kind: 'children', parentId: t.id })) out.push(c.id)
    }
    return out
  }

  // --------------------------------------------------------------- events

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  hasPendingChanges(): boolean {
    return this.upS.size + this.upT.size + this.delS.size + this.delT.size > 0
  }

  /** Return and clear everything mutated since the last drain (for one storage transaction). */
  drainChanges(): ChangeBatch {
    const pick = <T>(ids: Set<ID>, map: Map<ID, T>): T[] =>
      [...ids].flatMap((id) => {
        const v = map.get(id)
        return v ? [clone(v)] : []
      })
    const batch: ChangeBatch = {
      upsert: { spaces: pick(this.upS, this._spaces), folders: [], tabs: pick(this.upT, this._tabs) },
      delete: { spaces: [...this.delS], folders: [], tabs: [...this.delT] },
    }
    this.upS.clear()
    this.upT.clear()
    this.delS.clear()
    this.delT.clear()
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
    if (input.icon !== undefined) s.icon = input.icon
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
      else s.icon = patch.icon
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

  /** Number of Spaces using a profile. */
  profileUsage(profileId: string): number {
    return [...this._spaces.values()].filter((s) => !s.private && s.profileId === profileId).length
  }

  /** Deletes the Space with its tabs. Returns the removed tab ids (so views can be destroyed). The Inbox can't be deleted. */
  deleteSpace(id: ID): { tabIds: ID[] } {
    const s = this.needSpace(id)
    if (isInbox(s)) throw new ModelError('invalid_argument', 'The Inbox cannot be deleted')
    if (this.normalSpaces().length <= 1) throw new ModelError('last_space', 'Cannot delete the last Space')
    if (this._activeSpaceId === id) {
      const list = this.normalSpaces()
      const i = list.findIndex((x) => x.id === id)
      const neighbor = list[i + 1] ?? list[i - 1]
      if (neighbor) this.doActivateSpace(neighbor.id)
    }
    const tabIds = [...this._tabs.values()].filter((t) => t.spaceId === id).map((t) => t.id)
    for (const tid of tabIds) {
      this._tabs.delete(tid)
      this.upT.delete(tid)
      this.delT.add(tid)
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
    return { tabIds }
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
    if (isInbox(s)) throw new ModelError('invalid_argument', 'The Inbox cannot be reordered')
    const list = this.normalSpaces().map((x) => x.id)
    const i = list.indexOf(id)
    const j = i + (dir === 1 ? 1 : -1)
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j]!, list[i]!]
    this.reorderSpaces(list)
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
  createTab(input: { spaceId?: ID; url: string; parentId?: ID; activate?: boolean }): Tab {
    let spaceId = input.spaceId ?? this._activeSpaceId
    let parentId: ID | null = null
    if (input.parentId) {
      const p = this.needTab(input.parentId)
      if (input.spaceId && input.spaceId !== p.spaceId) throw new ModelError('invalid_argument', 'Parent is in a different Space')
      this.assertCanParent(p)
      spaceId = p.spaceId
      parentId = p.id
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
    if (parentId) this.placeTab(tab, { kind: 'children', parentId }, 0)
    else {
      const atTop = this.deps.settings().tabs.newTabPosition === 'top'
      this.placeTab(tab, { kind: 'top', spaceId }, atTop ? 0 : Number.MAX_SAFE_INTEGER)
    }
    if (input.activate ?? true) this.doActivateTab(tab.id)
    this.emit()
    return clone(this._tabs.get(tab.id)!)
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
    const now = this.deps.now()
    const losing = this.activeTabId ? this._tabs.get(this.activeTabId) : undefined
    if (losing && losing.id !== id) this.stamp(losing, now)
    this._activeSpaceId = tab.spaceId
    this._activeTabBySpace[tab.spaceId] = id
    this.stamp(tab, now)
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
    const parentOk = sameSpace && !t.pinned && !!parent && !parent.pinned && !parent.parentId && parent.spaceId === spaceId
    const tab: Tab = { ...t, spaceId, folderId: null, parentId: parentOk ? t.parentId : null }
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
        : { kind: 'top', spaceId }
    const sameContainer = sameSpace && (parentOk || !t.parentId)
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
    // A parent that locks or leaves the Space hands its children to the top level in its place.
    const staysTopLevelHere = !pinned && !parentId && sameSpace
    if (!staysTopLevelHere && this.hasChildren(tab.id)) this.promoteChildren(tab)

    tab.spaceId = targetSpaceId
    tab.parentId = parentId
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
    const top = this.tabItems({ kind: 'top', spaceId: tab.spaceId })
    const prev = top[top.findIndex((t) => t.id === id) - 1]
    if (!prev) throw new ModelError('invalid_argument', 'No previous tab to nest under')
    this.moveTab(id, { parentId: prev.id, index: Number.MAX_SAFE_INTEGER })
  }

  /** Make a subpage a top-level tab right after its old parent. Throws if it isn't a subpage. */
  outdent(id: ID): void {
    const tab = this.needTab(id)
    if (!tab.parentId) throw new ModelError('invalid_argument', 'Not a subpage')
    const parent = this.needTab(tab.parentId)
    this.moveTab(id, { parentId: null, index: parent.order + 1 })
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
    if (parent && parent.spaceId === spaceId && !parent.pinned && !parent.parentId && parent.snoozedUntil === undefined) {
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
      (a, b) => Number(isInbox(a)) - Number(isInbox(b)) || a.order - b.order || a.createdAt - b.createdAt,
    )
  }
  private normalSpaces(): Space[] {
    return this.sortedSpaces().filter((s) => !isInbox(s))
  }

  private needSpace(id: ID): Space {
    const s = this._spaces.get(id)
    if (!s) throw new ModelError('space_not_found', `Unknown Space: ${id}`)
    return s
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

  /** A parent must be unlocked and top-level (depth <= 2). */
  private assertCanParent(p: Tab) {
    if (p.pinned) throw new ModelError('invalid_argument', 'Locked tabs cannot have subpages')
    if (p.parentId) throw new ModelError('invalid_argument', 'Subpages cannot have subpages')
  }

  private hasChildren(id: ID): boolean {
    for (const t of this._tabs.values()) if (t.parentId === id && t.snoozedUntil === undefined) return true
    return false
  }

  private containerOf(tab: Tab): Container {
    if (tab.pinned) return { kind: 'pinned', spaceId: tab.spaceId }
    if (tab.parentId) return { kind: 'children', parentId: tab.parentId }
    return { kind: 'top', spaceId: tab.spaceId }
  }

  /** Tabs of a container sorted by order (ties broken by creation for determinism). */
  private tabItems(c: Container): Tab[] {
    const out: Tab[] = []
    for (const t of this._tabs.values()) {
      if (t.snoozedUntil !== undefined) continue // snoozed tabs are in no container
      const inC =
        c.kind === 'pinned'
          ? t.pinned && t.spaceId === c.spaceId
          : c.kind === 'children'
            ? !t.pinned && t.parentId === c.parentId
            : !t.pinned && !t.parentId && t.spaceId === c.spaceId
      if (inC) out.push(t)
    }
    return out.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  }

  private setOrders(list: Tab[]) {
    list.forEach((t, i) => {
      if (t.order !== i) {
        t.order = i
        this.markT(t)
      }
    })
  }

  private renumberContainer(c: Container) {
    this.setOrders(this.tabItems(c))
  }

  /** Insert `tab` (fields already set) at `index` in `c`, keeping orders dense. Adds to the map if new. */
  private placeTab(tab: Tab, c: Container, index: number) {
    this._tabs.set(tab.id, tab)
    const list = this.tabItems(c).filter((t) => t.id !== tab.id)
    const at = Math.max(0, Math.min(Math.floor(index), list.length))
    list.splice(at, 0, tab)
    this.markT(tab)
    this.setOrders(list)
  }

  /** Children take the parent's slot in the top level, keeping their order. The parent itself is left untouched. */
  private promoteChildren(parent: Tab) {
    const kids = this.tabItems({ kind: 'children', parentId: parent.id })
    if (!kids.length) return
    const top = this.tabItems({ kind: 'top', spaceId: parent.spaceId })
    const at = top.findIndex((t) => t.id === parent.id)
    for (const k of kids) {
      k.parentId = null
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

  /** Next below in the visual list, else above, else null. Children hidden under collapsed parents are skipped. */
  private neighborOf(tab: Tab): ID | null {
    const list = this.visualOrder(tab.spaceId, { includeCollapsed: true }).filter((id) => {
      if (id === tab.id) return true
      const t = this._tabs.get(id)!
      if (!t.parentId || t.parentId === tab.parentId || t.parentId === tab.id) return true
      return !this._tabs.get(t.parentId)?.collapsed
    })
    const i = list.indexOf(tab.id)
    return list[i + 1] ?? list[i - 1] ?? null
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
