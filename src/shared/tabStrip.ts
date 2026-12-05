/**
 * The top tab bar (always shown): what it lists, in order. Pure.
 *
 * - Locked tabs first, as icon-only tabs.
 * - Then the Space's top level in its own order: loose tabs (each followed by its subpages), tab groups, and saved
 *   folders that are open.
 * - A tab group is always in the bar as a coloured chip; its tabs follow while it is expanded (click the chip to
 *   collapse it, like Chrome).
 * - A saved folder lives in the sidebar. Opening it there puts it in the bar as a group (chip + its tabs); closing it
 *   takes it out of the bar again. Its tabs stay in the folder either way.
 */
import type { Folder, TabView } from './model'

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
}
export interface StripChip {
  kind: 'chip'
  folder: Folder
  /** Tabs inside, subpages included. */
  count: number
  open: boolean
}
export type StripEntry = StripTab | StripChip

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

export function buildStrip(view: StripSource): StripEntry[] {
  const out: StripEntry[] = []
  for (const n of view.lockedNodes) out.push(...tabsOf(n, undefined, true))
  for (const it of view.items) {
    if (it.kind === 'tab') {
      out.push(...tabsOf(it.node))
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
