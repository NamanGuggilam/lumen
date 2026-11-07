import type { ID, Tab } from '../../../../shared/model'
import type { MoveTabTarget } from './actions'

export interface Point {
  x: number
  y: number
}
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export const DRAG_THRESHOLD = 5
export const EDGE_SCROLL_ZONE = 28
export const EDGE_SCROLL_STEP = 10

export const inRect = (p: Point, r: Rect) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom

export type DropTarget =
  | { zone: 'locked'; index: number; anchorId: ID | null; edge: 'before' | 'after' | 'end' }
  | {
      zone: 'tree'
      /** null = top level; otherwise the (top-level, unlocked) parent the tab becomes a subpage of. */
      parentId: ID | null
      /** null = not in a folder; otherwise the folder the tab lands in (top-level tabs only). */
      folderId: ID | null
      /** Position among the destination siblings: top-level items (tabs and folders), a folder's tabs, or a parent's subpages. */
      index: number
      anchorId: ID | null
      edge: 'before' | 'after' | 'into' | 'end'
    }
  | { zone: 'space'; spaceId: ID }
  /** Over the Favorites grid: drop adds the tab as a favorite at tile `index`. */
  | { zone: 'favorites'; index: number }

export interface TreeRowGeom {
  id: ID
  /** The row is a locked tab or a subpage of one (the first rows of the list). */
  locked?: boolean
  rect: Rect
  /** 'folder' rows are folder headers; default 'tab'. */
  kind?: 'tab' | 'folder'
  /** null for top-level rows. */
  parentId: ID | null
  /** The folder a tab row sits in (null at the top level; unused on folder rows). */
  folderId?: ID | null
  /** Index among its siblings (top level incl. folders, a folder's tabs, or inside the parent). */
  index: number
  /** Subpage rows: the parent's index among its own siblings. */
  parentIndex?: number
  /** Top-level tab rows. */
  hasChildren: boolean
  collapsed: boolean
  /** Tab rows: subpage count. Folder rows: number of top-level tabs inside. */
  childCount: number
  /** Last subpage of this row (or of this row's parent), for drawing the indicator below a group. */
  lastChildId: ID | null
  /** The top-level item (loose tab or folder) this row belongs to, and that item's index in the top-level list. */
  topId?: ID
  topIndex?: number
}

export interface DragInfo {
  id: ID
  /** A tab that has subpages can't become a subpage itself (max depth 2). */
  hasChildren: boolean
  /** Dragging a folder: it only reorders among the top-level items. */
  isFolder?: boolean
  /** The dragged tab is locked (it can't become a subpage of a locked row). */
  locked?: boolean
}

const lockedAt = (index: number, anchorId: ID | null, edge: 'before' | 'after'): DropTarget => ({ zone: 'locked', index, anchorId, edge })

const top = (index: number, anchorId: ID | null, edge: 'before' | 'after'): DropTarget => ({ zone: 'tree', parentId: null, folderId: null, index, anchorId, edge })

/** Folder drag: before/after the top-level item (tab group or folder with its tabs) under the pointer. */
function folderDropTarget(p: Point, rows: TreeRowGeom[], topCount: number): DropTarget {
  const end: DropTarget = { zone: 'tree', parentId: null, folderId: null, index: topCount, anchorId: null, edge: 'end' }
  const blocks = new Map<ID, { index: number; top: number; bottom: number }>()
  for (const r of rows.filter((x) => !x.locked)) {
    const id = r.topId ?? r.id
    const b = blocks.get(id)
    if (!b) blocks.set(id, { index: r.topIndex ?? r.index, top: r.rect.top, bottom: r.rect.bottom })
    else {
      b.top = Math.min(b.top, r.rect.top)
      b.bottom = Math.max(b.bottom, r.rect.bottom)
    }
  }
  const list = [...blocks.entries()].sort((a, b) => a[1].top - b[1].top)
  if (list.length === 0 || p.y > list[list.length - 1]![1].bottom) return end
  let pick = list.find(([, b]) => p.y >= b.top && p.y <= b.bottom)
  if (!pick) pick = p.y < list[0]![1].top ? list[0]! : list.reduce((a, c) => (Math.abs(p.y - c[1].top) < Math.abs(p.y - a[1].top) ? c : a))
  const [id, b] = pick
  return p.y > (b.top + b.bottom) / 2 ? top(b.index + 1, id, 'after') : top(b.index, id, 'before')
}

/**
 * Drop position inside the Tabs section. Rows are in visual order.
 * Tab rows split into thirds: top = before, middle = become its subpage (when allowed), bottom = after.
 * Folder headers split the same way: middle drops INTO the folder (end of its tabs).
 */
export function treeDropTarget(p: Point, rows: TreeRowGeom[], topCount: number, drag: DragInfo): DropTarget {
  const end: DropTarget = { zone: 'tree', parentId: null, folderId: null, index: topCount, anchorId: null, edge: 'end' }
  if (rows.length === 0) return end
  if (drag.isFolder) return folderDropTarget(p, rows, topCount)
  const first = rows[0]!
  const last = rows[rows.length - 1]!
  if (p.y > last.rect.bottom) return end
  let row = rows.find((r) => p.y >= r.rect.top && p.y <= r.rect.bottom)
  if (!row) {
    if (p.y < first.rect.top) row = first
    else {
      let best = Infinity
      for (const r of rows) {
        const d = Math.min(Math.abs(p.y - r.rect.top), Math.abs(p.y - r.rect.bottom))
        if (d < best) {
          best = d
          row = r
        }
      }
    }
  }
  if (!row) return end
  const h = row.rect.bottom - row.rect.top || 1
  const rel = (p.y - row.rect.top) / h

  if (row.kind === 'folder') {
    if (rel >= 1 / 3 && rel <= 2 / 3) {
      return { zone: 'tree', parentId: null, folderId: row.id, index: row.childCount, anchorId: row.id, edge: 'into' }
    }
    if (rel < 1 / 3) return top(row.index, row.id, 'before')
    // Below an open folder with tabs: the first slot inside it.
    if (!row.collapsed && row.childCount > 0) return { zone: 'tree', parentId: null, folderId: row.id, index: 0, anchorId: row.id, edge: 'after' }
    return top(row.index + 1, row.id, 'after')
  }

  if (row.locked && row.parentId === null) {
    // A locked row: top / bottom edge = lock before / after it, middle = nest as its subpage.
    const nestable = !drag.hasChildren && !drag.locked && row.id !== drag.id
    if (nestable && rel >= 1 / 3 && rel <= 2 / 3) {
      return { zone: 'tree', parentId: row.id, folderId: null, index: row.childCount, anchorId: row.id, edge: 'into' }
    }
    const after = nestable ? rel > 2 / 3 : rel > 0.5
    if (!after) return lockedAt(row.index, row.id, 'before')
    if (row.hasChildren && !row.collapsed) {
      return nestable
        ? { zone: 'tree', parentId: row.id, folderId: null, index: 0, anchorId: row.id, edge: 'after' }
        : lockedAt(row.index + 1, row.lastChildId ?? row.id, 'after')
    }
    return lockedAt(row.index + 1, row.id, 'after')
  }

  const folderId = row.folderId ?? null
  const where = (index: number, anchorId: ID | null, edge: 'before' | 'after'): DropTarget => ({ zone: 'tree', parentId: null, folderId, index, anchorId, edge })

  if (row.parentId === null) {
    const nestable = !drag.hasChildren && row.id !== drag.id
    if (nestable && rel >= 1 / 3 && rel <= 2 / 3) {
      return { zone: 'tree', parentId: row.id, folderId: null, index: row.childCount, anchorId: row.id, edge: 'into' }
    }
    const after = nestable ? rel > 2 / 3 : rel > 0.5
    if (!after) return where(row.index, row.id, 'before')
    if (row.hasChildren && !row.collapsed) {
      // Below an open parent: its first subpage, or (for a tab that can't nest) after the whole group.
      return nestable
        ? { zone: 'tree', parentId: row.id, folderId: null, index: 0, anchorId: row.id, edge: 'after' }
        : where(row.index + 1, row.lastChildId ?? row.id, 'after')
    }
    return where(row.index + 1, row.id, 'after')
  }

  // Subpage row.
  if (row.locked && (drag.hasChildren || drag.locked)) return lockedAt((row.parentIndex ?? 0) + 1, row.lastChildId ?? row.id, 'after')
  if (drag.hasChildren) {
    return where((row.parentIndex ?? 0) + 1, row.lastChildId ?? row.id, 'after')
  }
  const after = rel > 0.5
  return {
    zone: 'tree',
    parentId: row.parentId,
    folderId: null,
    index: row.index + (after ? 1 : 0),
    anchorId: row.id,
    edge: after ? 'after' : 'before',
  }
}

type MoveTab = Pick<Tab, 'id' | 'spaceId' | 'parentId' | 'pinned' | 'order'> & { folderId?: ID | null }

const containerKey = (t: { spaceId: ID; pinned: boolean; parentId: ID | null; folderId?: ID | null }) =>
  `${t.spaceId}|${t.pinned ? 'p' : t.parentId ? 'c:' + t.parentId : t.folderId ? 'f:' + t.folderId : 'l'}`

export interface MoveContext {
  /** The Space's top-level items (loose tabs and folders) in visual order: the index space of top-level drops. */
  topOrder?: ID[]
}

/**
 * Turn a drop target into a `moveTab` payload. Target indices are pre-removal;
 * the result is post-removal. Returns null for no-ops and for moves the tree doesn't allow
 * (nesting under itself, a tab with subpages becoming a subpage or being locked).
 */
export function resolveMove(tabs: MoveTab[], dragId: ID, target: DropTarget, ctx: MoveContext = {}): MoveTabTarget | null {
  const tab = tabs.find((t) => t.id === dragId)
  if (!tab) return null
  const hasChildren = tabs.some((t) => t.parentId === dragId)
  if (target.zone === 'space' && target.spaceId === tab.spaceId) return null
  if (target.zone === 'tree' && target.parentId !== null && (hasChildren || target.parentId === dragId)) return null

  const dest = {
    spaceId: target.zone === 'space' ? target.spaceId : tab.spaceId,
    pinned: target.zone === 'locked',
    parentId: target.zone === 'tree' ? target.parentId : null,
    folderId: target.zone === 'tree' && target.parentId === null ? target.folderId : null,
  }
  const srcKey = containerKey(tab)
  const destKey = containerKey(dest)
  const siblings = tabs.filter((t) => containerKey(t) === srcKey).sort((a, b) => a.order - b.order)
  const isTopLevel = srcKey.endsWith('|l')
  const srcIndex = isTopLevel && ctx.topOrder ? ctx.topOrder.indexOf(dragId) : siblings.findIndex((t) => t.id === dragId)

  let index =
    target.zone === 'space'
      ? tabs.filter((t) => t.id !== dragId && containerKey(t) === destKey).length
      : target.index
  const same = srcKey === destKey
  if (same && srcIndex < index) index -= 1
  if (same && index === srcIndex) return null

  const out: MoveTabTarget = { parentId: dest.parentId, folderId: dest.folderId, pinned: dest.pinned, index }
  if (target.zone === 'space') out.spaceId = target.spaceId
  return out
}

/** A folder drag's drop: its final index among the top-level items, or null for a no-op. */
export function resolveFolderMove(topOrder: ID[], folderId: ID, target: DropTarget): number | null {
  if (target.zone !== 'tree' || target.parentId !== null || target.folderId !== null) return null
  const src = topOrder.indexOf(folderId)
  if (src < 0) return null
  let index = target.index
  if (src < index) index -= 1
  return index === src ? null : index
}
