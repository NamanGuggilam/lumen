/**
 * The top tab bar (always shown): what it lists, in order. Pure.
 *
 * - Locked tabs first, as icon-only tabs.
 * - Then the Space's top level in its own order: loose tabs (each followed by its subpages), tab groups, and saved
 *   folders that are open.
 * - A tab group is always in the bar as a coloured chip; its tabs follow while it is expanded (click the chip to
 *   collapse it, like Chrome).
 * - A loose tab with subpages (tabs opened from it, indented under it in the sidebar) is a group too, without anyone
 *   making one: a chip in a colour of its own, then the tab and its subpages underlined in that colour. Collapsing
 *   it is collapsing the subpages (`tab.collapsed`); the bar then shows the chip alone, like any collapsed group.
 * - A saved folder lives in the sidebar. Opening it there puts it in the bar as a group (chip + its tabs); closing it
 *   takes it out of the bar again. Its tabs stay in the folder either way.
 */
import { SPACE_PALETTE, type Folder, type TabView } from './model'

export interface StripTab {
  kind: 'tab'
  tab: TabView
  /** Icon-only (a locked tab). */
  locked: boolean
  /** The group or folder the tab is shown under, for its coloured underline. */
  group?: { id: string; color?: string }
  /** A subpage of the tab before it. */
  child: boolean
  /** This tab has subpages showing after it (it and they are drawn as one joined run). */
  parent?: boolean
  /** The last subpage of its parent's run. */
  lastChild?: boolean
  /** Part of a family (a tab and its subpages shown as a group): `group` is then the family's, not a real folder. */
  family?: boolean
}
/** The chip of a family: a loose tab and its subpages, shown as a group. */
export interface StripFamily {
  kind: 'family'
  parent: TabView
  /** The tab and its subpages. */
  count: number
  open: boolean
  color: string
}
export interface StripChip {
  kind: 'chip'
  folder: Folder
  /** Tabs inside, subpages included. */
  count: number
  open: boolean
}
export type StripEntry = StripTab | StripChip | StripFamily

interface Node {
  tab: TabView
  children: TabView[]
}
export interface StripSource {
  lockedNodes: Node[]
  items: ({ kind: 'tab'; node: Node } | { kind: 'folder'; node: { folder: Folder; nodes: Node[]; tabCount: number } })[]
}

const tabsOf = (n: Node, group?: StripTab['group'], locked = false): StripTab[] => {
  const kids = n.tab.collapsed ? [] : n.children
  return [
    { kind: 'tab', tab: n.tab, locked, group, child: false, ...(kids.length ? { parent: true } : {}) },
    ...kids.map((c, i): StripTab => ({ kind: 'tab', tab: c, locked: false, group, child: true, ...(i === kids.length - 1 ? { lastChild: true } : {}) })),
  ]
}

/** A family's colour: one of the group colours, always the same for the same tab. */
export function familyColor(tabId: string): string {
  let h = 0
  for (let i = 0; i < tabId.length; i++) h = (h * 31 + tabId.charCodeAt(i)) >>> 0
  return SPACE_PALETTE[h % SPACE_PALETTE.length]!
}

export function buildStrip(view: StripSource): StripEntry[] {
  const out: StripEntry[] = []
  for (const n of view.lockedNodes) out.push(...tabsOf(n, undefined, true))
  for (const it of view.items) {
    if (it.kind === 'tab') {
      const { tab, children } = it.node
      if (!children.length) {
        out.push(...tabsOf(it.node))
        continue
      }
      const color = familyColor(tab.id)
      const open = !tab.collapsed
      out.push({ kind: 'family', parent: tab, count: children.length + 1, open, color })
      if (open) out.push(...tabsOf(it.node, { id: `family:${tab.id}`, color }).map((e) => ({ ...e, family: true })))
      continue
    }
    const { folder, nodes, tabCount } = it.node
    const open = !folder.collapsed
    if (!folder.group && !open) continue // a closed saved folder is only in the sidebar
    out.push({ kind: 'chip', folder, count: tabCount, open })
    if (open) for (const n of nodes) out.push(...tabsOf(n, { id: folder.id, color: folder.color }))
  }
  return out
}

/** Saved folders of a Space view: what the sidebar lists while tabs are in the top bar (tab groups are bar-only). */
export function savedFolders<T extends { kind: string; node: unknown }>(items: readonly T[]): T[] {
  return items.filter((it) => it.kind === 'folder' && !(it.node as { folder: Folder }).folder.group)
}

/** Where a dragged tab would land: before or after another tab of the bar. */
export interface DropAt {
  targetId: string
  edge: 'before' | 'after'
}

/**
 * The model move for dropping tab `dragId` at `at`: into the target's group or folder (or the top level), at the
 * target's position. A subpage target stands for its parent. Null when the target is not in the view.
 */
export function dropMove(view: StripSource, dragId: string, at: DropAt): { folderId: string | null; index: number } | null {
  for (let i = 0; i < view.items.length; i++) {
    const it = view.items[i]!
    if (it.kind === 'tab') {
      if (it.node.tab.id !== at.targetId && !it.node.children.some((c) => c.id === at.targetId)) continue
      // Top level: positions count loose tabs and folders together; the dragged tab leaving shifts later ones up.
      const from = view.items.findIndex((x) => x.kind === 'tab' && x.node.tab.id === dragId)
      const raw = i + (at.edge === 'after' ? 1 : 0)
      return { folderId: null, index: from >= 0 && from < raw ? raw - 1 : raw }
    }
    const j = it.node.nodes.findIndex((n) => n.tab.id === at.targetId || n.children.some((c) => c.id === at.targetId))
    if (j < 0) continue
    const from = it.node.nodes.findIndex((n) => n.tab.id === dragId)
    const raw = j + (at.edge === 'after' ? 1 : 0)
    return { folderId: it.node.folder.id, index: from >= 0 && from < raw ? raw - 1 : raw }
  }
  return null
}

/**
 * ⌘-click (or Shift-click) in the tab bar: every tab from the last selected one (`anchorId`, else the active tab)
 * to the clicked one, in bar order, both ends included. Chips are skipped. Just the clicked tab when there is no
 * usable anchor.
 */
/** Every id from `anchorId` to `clickedId` in `ids` (either direction); just the clicked one when there is no anchor in the list. */
export function rangeOfIds(ids: readonly string[], anchorId: string | null, clickedId: string): string[] {
  const to = ids.indexOf(clickedId)
  if (to < 0) return []
  const from = anchorId ? ids.indexOf(anchorId) : -1
  if (from < 0) return [clickedId]
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1)
}

export function rangeSelection(entries: readonly StripEntry[], anchorId: string | null, clickedId: string): string[] {
  return rangeOfIds(
    entries.flatMap((e) => (e.kind === 'tab' ? [e.tab.id] : [])),
    anchorId,
    clickedId,
  )
}

/** Of a selection, the tabs that can go into a group or folder: not locked, not a subpage (those follow their parent). */
export function groupable(entries: readonly StripEntry[], selected: ReadonlySet<string>): string[] {
  return entries.flatMap((e) => (e.kind === 'tab' && selected.has(e.tab.id) && !e.locked && !e.child ? [e.tab.id] : []))
}

/** One thing in the bar that has just gone (a closed tab, the tabs of a group that collapsed), kept on screen while it shrinks away. */
export interface Leaving<T> {
  item: T
  key: string
  /** Keys of what came before it in the bar when it left, nearest first: where to keep drawing it. */
  before: string[]
}

/** What was in `before` and is not in `now`, each with the keys that preceded it (nearest first). */
export function departed<T>(before: readonly T[], now: readonly T[], keyOf: (t: T) => string): Leaving<T>[] {
  const here = new Set(now.map(keyOf))
  const out: Leaving<T>[] = []
  before.forEach((item, i) => {
    const key = keyOf(item)
    if (here.has(key)) return
    out.push({
      item,
      key,
      before: before
        .slice(0, i)
        .map(keyOf)
        .reverse(),
    })
  })
  return out
}

/**
 * The bar's list with the leaving things put back where they were: each goes right after the nearest thing that
 * was before it and is still drawn (another leaving thing counts), or first when there is none.
 */
export function withLeaving<T>(now: readonly T[], leaving: readonly Leaving<T>[], keyOf: (t: T) => string): { item: T; key: string; leaving: boolean }[] {
  const out = now.map((item) => ({ item, key: keyOf(item), leaving: false }))
  const here = new Set(out.map((o) => o.key))
  for (const l of leaving) {
    if (here.has(l.key)) continue
    const anchor = l.before.find((k) => here.has(k))
    const at = anchor === undefined ? 0 : out.findIndex((o) => o.key === anchor) + 1
    out.splice(at, 0, { item: l.item, key: l.key, leaving: true })
    here.add(l.key)
  }
  return out
}

const DAY_MS = 86_400_000
/** A fully faded tab is this many times older than one that has just started to fade. */
export const TAB_AGE_FULL_FACTOR = 4

/**
 * How stale a tab is, 0 (fresh) to 1 (fully faded): 0 until it has gone `afterDays` without a visit, then rising
 * evenly to 1 at four times that. `lastFocusedAt` is when you last left it (or opened it).
 */
export function tabAge(lastFocusedAt: number, now: number, afterDays: number): number {
  const start = afterDays * DAY_MS
  const idle = now - lastFocusedAt
  if (!(idle > start) || start <= 0) return 0
  return Math.min(1, (idle - start) / (start * (TAB_AGE_FULL_FACTOR - 1)))
}
