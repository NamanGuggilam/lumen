/**
 * Pure, Electron-free domain model for Spaces, folders and tabs.
 *
 * ORDERING DESIGN (read this first)
 * Every tab lives in exactly one container, and `order` is dense 0..n-1 inside it:
 *   - pinned grid  (tab.pinned)                         -> per Space
 *   - loose list   (!pinned && folderId === null)       -> per Space
 *   - a folder     (folderId === folder.id)             -> per folder
 * Folders themselves sit in the Space's loose list. Loose TABS and FOLDERS SHARE ONE
 * ordering space: together they are dense 0..(tabs+folders-1), so `Tab.order` of a loose
 * tab and `Folder.order` are directly comparable and a folder can sit between two loose
 * tabs (as in Arc). `moveTab(..., {folderId: null, index})` indexes into that combined list.
 * Display (`visualOrder`): pinned grid, then loose list top-to-bottom, expanding each
 * folder in place into its tabs.
 */
import type { Folder, ID, Space, Tab } from '../../shared/model'
import { SEED_SPACES } from '../../shared/model'
import type { Settings } from '../../shared/settings'
import { ModelError } from './errors'

export { ModelError }

export const CLOSED_STACK_LIMIT = 25

export interface ModelDeps {
  now: () => number
  newId: () => string
  settings: () => Settings
}

export interface ModelInit {
  spaces?: Space[]
  folders?: Folder[]
  tabs?: Tab[]
  activeSpaceId?: ID | null
  activeTabBySpace?: Record<ID, ID>
}

export interface ChangeBatch {
  upsert: { spaces: Space[]; folders: Folder[]; tabs: Tab[] }
  delete: { spaces: ID[]; folders: ID[]; tabs: ID[] }
}

export type TabMetaPatch = Partial<Pick<Tab, 'url' | 'title' | 'faviconUrl' | 'navHistory' | 'zoom'>>

export interface MoveTabOptions {
  /** Target Space (default: current). */
  spaceId?: ID
  /** ID = into that folder, null = loose list, undefined = keep (loose when changing Space or unpinning). */
  folderId?: ID | null
  /** true = pinned grid, false = unpin, undefined = keep. */
  pinned?: boolean
  /** Final position inside the target container (clamped). */
  index: number
}

type Container =
  | { kind: 'pinned'; spaceId: ID }
  | { kind: 'loose'; spaceId: ID }
  | { kind: 'folder'; folderId: ID }

type Item = { k: 't'; tab: Tab } | { k: 'f'; folder: Folder }
const itemOrder = (i: Item) => (i.k === 't' ? i.tab.order : i.folder.order)

const HEX = /^#[0-9a-fA-F]{6}$/

const clone = <T>(v: T): T => structuredClone(v)

export class BrowserModel {
  private readonly _spaces = new Map<ID, Space>()
  private readonly _folders = new Map<ID, Folder>()
  private readonly _tabs = new Map<ID, Tab>()
  private _activeSpaceId: ID | null = null
  private _activeTabBySpace: Record<ID, ID> = {}
  private closed: Tab[] = []

  private upS = new Set<ID>()
  private upF = new Set<ID>()
  private upT = new Set<ID>()
  private delS = new Set<ID>()
  private delF = new Set<ID>()
  private delT = new Set<ID>()
  private listeners = new Set<() => void>()

  private readonly deps: ModelDeps

  constructor(init: ModelInit, deps: ModelDeps) {
    this.deps = deps
    for (const s of init.spaces ?? []) this._spaces.set(s.id, clone(s))
    for (const f of init.folders ?? []) this._folders.set(f.id, clone(f))
    for (const t of init.tabs ?? []) this._tabs.set(t.id, clone(t))
    const first = this.sortedSpaces()[0]
    this._activeSpaceId =
      init.activeSpaceId && this._spaces.has(init.activeSpaceId) ? init.activeSpaceId : (first?.id ?? null)
    for (const [sid, tid] of Object.entries(init.activeTabBySpace ?? {})) {
      const t = this._tabs.get(tid)
      if (t && t.spaceId === sid && this._spaces.has(sid)) this._activeTabBySpace[sid] = tid
    }
  }

  // ---------------------------------------------------------------- reads

  /** Sorted by order. The objects are live: treat as read-only and mutate via operations. */
  get spaces(): readonly Space[] {
    return this.sortedSpaces()
  }
  get folders(): readonly Folder[] {
    return [...this._folders.values()]
  }
  get tabs(): readonly Tab[] {
    return [...this._tabs.values()]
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
  now(): number {
    return this.deps.now()
  }
  getTab(id: ID): Tab | undefined {
    return this._tabs.get(id)
  }
  getFolder(id: ID): Folder | undefined {
    return this._folders.get(id)
  }
  getSpace(id: ID): Space | undefined {
    return this._spaces.get(id)
  }

  /** Pinned grid then loose list with folders expanded in place. Collapsed folders' tabs are hidden unless includeCollapsed. */
  visualOrder(spaceId: ID, opts: { includeCollapsed?: boolean } = {}): ID[] {
    this.needSpace(spaceId)
    const out: ID[] = []
    for (const i of this.items({ kind: 'pinned', spaceId })) if (i.k === 't') out.push(i.tab.id)
    for (const item of this.items({ kind: 'loose', spaceId })) {
      if (item.k === 't') out.push(item.tab.id)
      else if (!item.folder.collapsed || opts.includeCollapsed) {
        for (const i of this.items({ kind: 'folder', folderId: item.folder.id })) if (i.k === 't') out.push(i.tab.id)
      }
    }
    return out
  }

  /** The Space's loose list as displayed (tabs and folders interleaved). */
  looseList(spaceId: ID): { type: 'tab' | 'folder'; id: ID }[] {
    this.needSpace(spaceId)
    return this.items({ kind: 'loose', spaceId }).map((i) =>
      i.k === 't' ? { type: 'tab' as const, id: i.tab.id } : { type: 'folder' as const, id: i.folder.id },
    )
  }

  // --------------------------------------------------------------- events

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  hasPendingChanges(): boolean {
    return this.upS.size + this.upF.size + this.upT.size + this.delS.size + this.delF.size + this.delT.size > 0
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
    this.upF.clear()
    this.upT.clear()
    this.delS.clear()
    this.delF.clear()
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
  private markF(f: Folder) {
    this.delF.delete(f.id)
    this.upF.add(f.id)
  }
  private markT(t: Tab) {
    this.delT.delete(t.id)
    this.upT.add(t.id)
  }

  // ---------------------------------------------------------------- seed

  /** Create the default Spaces on first run. Returns true if it seeded. */
  seedIfEmpty(): boolean {
    if (this._spaces.size > 0) return false
    SEED_SPACES.forEach((s, i) => this.addSpace({ name: s.name, color: s.color, icon: s.icon }, i))
    this._activeSpaceId = this.sortedSpaces()[0]?.id ?? null
    this.emit()
    return true
  }

  // -------------------------------------------------------------- spaces

  createSpace(input: { name: string; color: string; icon?: string }): Space {
    const s = this.addSpace(input, this._spaces.size)
    if (!this._activeSpaceId) this._activeSpaceId = s.id
    this.emit()
    return clone(s)
  }

  private addSpace(input: { name: string; color: string; icon?: string }, order: number): Space {
    const name = this.cleanName(input.name, 'Space name')
    if (!HEX.test(input.color)) throw new ModelError('invalid_argument', `Invalid color: ${input.color}`)
    const id = this.deps.newId()
    const s: Space = {
      id,
      name,
      color: input.color,
      order,
      createdAt: this.deps.now(),
      partition: `persist:space-${id}`,
    }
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

  /** Deletes the Space with its tabs and folders. Returns the removed tab ids (so views can be destroyed). */
  deleteSpace(id: ID): { tabIds: ID[] } {
    const s = this.needSpace(id)
    if (this._spaces.size <= 1) throw new ModelError('last_space', 'Cannot delete the last Space')
    if (this._activeSpaceId === id) {
      const list = this.sortedSpaces()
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
    for (const f of [...this._folders.values()]) {
      if (f.spaceId !== id) continue
      this._folders.delete(f.id)
      this.upF.delete(f.id)
      this.delF.add(f.id)
    }
    this._spaces.delete(s.id)
    this.upS.delete(s.id)
    this.delS.add(s.id)
    delete this._activeTabBySpace[id]
    this.closed = this.closed.filter((t) => t.spaceId !== id)
    this.sortedSpaces().forEach((sp, i) => {
      if (sp.order !== i) {
        sp.order = i
        this.markS(sp)
      }
    })
    this.emit()
    return { tabIds }
  }

  /** `ids` must be a permutation of all Space ids. */
  reorderSpaces(ids: ID[]): void {
    const all = this.sortedSpaces().map((s) => s.id)
    if (ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((i) => this._spaces.has(i))) {
      throw new ModelError('invalid_argument', 'reorderSpaces needs a permutation of all Space ids')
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

  activateSpace(id: ID): void {
    this.needSpace(id)
    this.doActivateSpace(id)
    this.emit()
  }

  /** Zero-based (⌘1 -> 0). Out of range is a no-op returning null. */
  activateSpaceByIndex(i: number): ID | null {
    const s = Number.isInteger(i) ? this.sortedSpaces()[i] : undefined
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

  createTab(input: { spaceId?: ID; url: string; folderId?: ID; activate?: boolean }): Tab {
    const spaceId = input.spaceId ?? this._activeSpaceId
    if (!spaceId) throw new ModelError('no_spaces', 'No Space to create a tab in')
    this.needSpace(spaceId)
    if (typeof input.url !== 'string') throw new ModelError('invalid_argument', 'url must be a string')
    let folderId: ID | null = null
    if (input.folderId) {
      const f = this.needFolder(input.folderId)
      if (f.spaceId !== spaceId) throw new ModelError('invalid_argument', 'Folder is in a different Space')
      folderId = f.id
    }
    const now = this.deps.now()
    const tab: Tab = {
      id: this.deps.newId(),
      spaceId,
      folderId,
      parentId: null,
      url: input.url,
      title: input.url,
      pinned: false,
      order: 0,
      createdAt: now,
      lastFocusedAt: now,
    }
    const target: Container = folderId ? { kind: 'folder', folderId } : { kind: 'loose', spaceId }
    const atTop = this.deps.settings().tabs.newTabPosition === 'top'
    this.placeTab(tab, target, atTop ? 0 : Number.MAX_SAFE_INTEGER)
    if (input.activate ?? true) this.doActivateTab(tab.id)
    this.emit()
    return clone(this._tabs.get(tab.id)!)
  }

  /** Switches Space if needed. Stamps lastFocusedAt on the tab losing focus and the one gaining it. */
  activateTab(id: ID): void {
    this.needTab(id)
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
   * Closes a tab and pushes it on the reopen stack. If it was its Space's active tab, the next
   * tab becomes active (and is stamped) and is returned: next below in the visual list, else above,
   * else null. If it wasn't active, the Space's current active tab is returned unchanged.
   */
  closeTab(id: ID): ID | null {
    const tab = this.needTab(id)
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

  /** Re-creates the most recently closed tab (same id), activates it, returns it; null if none. */
  reopenClosedTab(): Tab | null {
    const t = this.closed.pop()
    if (!t) return null
    const spaceId = this._spaces.has(t.spaceId) ? t.spaceId : this._activeSpaceId
    if (!spaceId) return null
    const sameSpace = spaceId === t.spaceId
    const folderOk = sameSpace && !!t.folderId && this._folders.get(t.folderId)?.spaceId === spaceId
    const tab: Tab = { ...t, spaceId, folderId: t.pinned || !folderOk ? null : t.folderId }
    if (!sameSpace) {
      tab.pinned = false
      delete tab.pinnedUrl
    }
    tab.lastFocusedAt = this.deps.now()
    const target: Container = tab.pinned
      ? { kind: 'pinned', spaceId }
      : tab.folderId
        ? { kind: 'folder', folderId: tab.folderId }
        : { kind: 'loose', spaceId }
    this.placeTab(tab, target, sameSpace ? t.order : 0)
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

  // ------------------------------------------------------------ ordering

  moveTab(id: ID, opts: MoveTabOptions): void {
    const tab = this.needTab(id)
    if (!Number.isFinite(opts.index) && opts.index !== Number.MAX_SAFE_INTEGER) {
      throw new ModelError('invalid_argument', 'index must be a number')
    }
    const targetSpaceId = opts.spaceId ?? tab.spaceId
    this.needSpace(targetSpaceId)
    const pinned = opts.pinned ?? tab.pinned
    let folderId: ID | null
    if (pinned) {
      if (opts.folderId) throw new ModelError('invalid_argument', 'Pinned tabs cannot be in a folder')
      folderId = null
    } else if (opts.folderId !== undefined) folderId = opts.folderId
    else folderId = targetSpaceId === tab.spaceId && !tab.pinned ? tab.folderId : null
    if (folderId) {
      const f = this.needFolder(folderId)
      if (f.spaceId !== targetSpaceId) throw new ModelError('invalid_argument', 'Folder is in a different Space')
    }

    const source = this.containerOf(tab)
    const oldSpaceId = tab.spaceId
    if (oldSpaceId !== targetSpaceId && this._activeTabBySpace[oldSpaceId] === id) {
      const n = this.neighborOf(tab)
      if (n) this._activeTabBySpace[oldSpaceId] = n
      else delete this._activeTabBySpace[oldSpaceId]
    }
    tab.spaceId = targetSpaceId
    tab.folderId = folderId
    if (pinned && !tab.pinned) tab.pinnedUrl = tab.url
    if (!pinned) delete tab.pinnedUrl
    tab.pinned = pinned
    this.markT(tab)
    this.renumberContainer(source)
    this.placeTab(tab, this.containerOf(tab), opts.index)
    this.emit()
  }

  /** Appends to the end of the pinned grid. */
  pinTab(id: ID): void {
    const tab = this.needTab(id)
    if (tab.pinned) return
    this.moveTab(id, { pinned: true, index: Number.MAX_SAFE_INTEGER })
  }

  /** Moves to the top of the loose list. */
  unpinTab(id: ID): void {
    const tab = this.needTab(id)
    if (!tab.pinned) return
    this.moveTab(id, { pinned: false, folderId: null, index: 0 })
  }

  /** Resets a pinned tab's url to its pinnedUrl and returns it (caller loads it). */
  returnHome(id: ID): string {
    const tab = this.needTab(id)
    if (!tab.pinned || !tab.pinnedUrl) throw new ModelError('invalid_argument', 'Tab is not pinned')
    if (tab.url !== tab.pinnedUrl) {
      tab.url = tab.pinnedUrl
      this.markT(tab)
      this.emit()
    }
    return tab.pinnedUrl
  }

  /** True when a pinned tab's origin+path differ from its pinnedUrl. */
  isAwayFromHome(tab: Pick<Tab, 'pinned' | 'pinnedUrl' | 'url'>): boolean {
    return isAwayFromHome(tab)
  }

  // ------------------------------------------------------------- folders

  createFolder(input: { spaceId: ID; name?: string; tabIds?: ID[] }): Folder {
    this.needSpace(input.spaceId)
    const name = input.name === undefined ? 'New Folder' : this.cleanName(input.name, 'Folder name')
    const tabIds = [...new Set(input.tabIds ?? [])]
    const tabs = tabIds.map((tid) => {
      const t = this.needTab(tid)
      if (t.spaceId !== input.spaceId) throw new ModelError('invalid_argument', 'Tab is in a different Space')
      if (t.pinned) throw new ModelError('invalid_argument', 'Pinned tabs cannot go in a folder')
      return t
    })
    const loose = this.items({ kind: 'loose', spaceId: input.spaceId })
    const idxs = tabs.map((t) => loose.findIndex((i) => i.k === 't' && i.tab.id === t.id)).filter((i) => i >= 0)
    const at = idxs.length ? Math.min(...idxs) : 0
    const folder: Folder = { id: this.deps.newId(), spaceId: input.spaceId, name, collapsed: false, order: 0 }

    // Source folders to renumber after their tabs leave.
    const srcFolders = new Set<ID>()
    for (const t of tabs) if (t.folderId) srcFolders.add(t.folderId)

    const memberIds = new Set(tabIds)
    const rest = loose.filter((i) => !(i.k === 't' && memberIds.has(i.tab.id)))
    this._folders.set(folder.id, folder)
    this.markF(folder)
    tabs.forEach((t, i) => {
      t.folderId = folder.id
      t.order = i
      this.markT(t)
    })
    rest.splice(Math.min(at, rest.length), 0, { k: 'f', folder })
    this.setOrders(rest)
    for (const fid of srcFolders) this.renumberContainer({ kind: 'folder', folderId: fid })
    this.emit()
    return clone(folder)
  }

  renameFolder(id: ID, name: string): Folder {
    const f = this.needFolder(id)
    f.name = this.cleanName(name, 'Folder name')
    this.markF(f)
    this.emit()
    return clone(f)
  }

  /** Toggles (or sets, if `collapsed` given). Returns the new state. */
  toggleFolder(id: ID, collapsed?: boolean): boolean {
    const f = this.needFolder(id)
    f.collapsed = collapsed ?? !f.collapsed
    this.markF(f)
    this.emit()
    return f.collapsed
  }

  /** Removes the folder; its tabs take its place in the loose list, in their relative order. */
  deleteFolder(id: ID): void {
    const f = this.needFolder(id)
    const members = this.items({ kind: 'folder', folderId: id })
    const loose = this.items({ kind: 'loose', spaceId: f.spaceId })
    const at = loose.findIndex((i) => i.k === 'f' && i.folder.id === id)
    for (const m of members) if (m.k === 't') m.tab.folderId = null
    loose.splice(at, 1, ...members)
    this._folders.delete(id)
    this.upF.delete(id)
    this.delF.add(id)
    for (const m of members) if (m.k === 't') this.markT(m.tab)
    this.setOrders(loose)
    this.emit()
  }

  // ------------------------------------------- archive / restore support

  /**
   * Removes tabs without touching the reopen stack (used by archiving). Fixes the active-tab map.
   * Returns the removed tabs (copies). Unknown ids are ignored.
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

  /** Brings an archived tab back (same id) at the top of its Space's loose list, as freshly focused. Not activated. */
  restoreArchived(a: { id: ID; spaceId: ID; url: string; title: string; faviconUrl?: string }): Tab {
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
    this.placeTab(tab, { kind: 'loose', spaceId }, 0)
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
    return [...this._spaces.values()].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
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

  private containerOf(tab: Tab): Container {
    if (tab.pinned) return { kind: 'pinned', spaceId: tab.spaceId }
    if (tab.folderId) return { kind: 'folder', folderId: tab.folderId }
    return { kind: 'loose', spaceId: tab.spaceId }
  }

  /** Items of a container sorted by order (ties broken deterministically). */
  private items(c: Container): Item[] {
    const out: Item[] = []
    if (c.kind === 'folder') {
      for (const t of this._tabs.values()) if (!t.pinned && t.folderId === c.folderId) out.push({ k: 't', tab: t })
    } else if (c.kind === 'pinned') {
      for (const t of this._tabs.values()) if (t.pinned && t.spaceId === c.spaceId) out.push({ k: 't', tab: t })
    } else {
      for (const t of this._tabs.values()) if (!t.pinned && !t.folderId && t.spaceId === c.spaceId) out.push({ k: 't', tab: t })
      for (const f of this._folders.values()) if (f.spaceId === c.spaceId) out.push({ k: 'f', folder: f })
    }
    return out.sort((a, b) => itemOrder(a) - itemOrder(b) || (a.k === 'f' ? -1 : 1) - (b.k === 'f' ? -1 : 1))
  }

  private setOrders(list: Item[]) {
    list.forEach((item, i) => {
      if (item.k === 't') {
        if (item.tab.order !== i) {
          item.tab.order = i
          this.markT(item.tab)
        }
      } else if (item.folder.order !== i) {
        item.folder.order = i
        this.markF(item.folder)
      }
    })
  }

  private renumberContainer(c: Container) {
    this.setOrders(this.items(c))
  }

  /** Insert `tab` (fields already set) at `index` in `c`, keeping orders dense. Adds to the map if new. */
  private placeTab(tab: Tab, c: Container, index: number) {
    this._tabs.set(tab.id, tab)
    const list = this.items(c).filter((i) => !(i.k === 't' && i.tab.id === tab.id))
    const at = Math.max(0, Math.min(Math.floor(index), list.length))
    list.splice(at, 0, { k: 't', tab })
    this.markT(tab)
    this.setOrders(list)
  }

  private detachTab(tab: Tab) {
    const c = this.containerOf(tab)
    this._tabs.delete(tab.id)
    this.upT.delete(tab.id)
    this.delT.add(tab.id)
    this.renumberContainer(c)
  }

  /** Next below in the visual list, else above, else null. Tabs hidden in other collapsed folders are skipped. */
  private neighborOf(tab: Tab): ID | null {
    const list = this.visualOrder(tab.spaceId, { includeCollapsed: true }).filter((id) => {
      if (id === tab.id) return true
      const t = this._tabs.get(id)!
      if (!t.folderId || t.folderId === tab.folderId) return true
      return !this._folders.get(t.folderId)?.collapsed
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
