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
      index: number
      anchorId: ID | null
      edge: 'before' | 'after' | 'into' | 'end'
    }
  | { zone: 'space'; spaceId: ID }

export interface TileGeom {
  id: ID
  index: number
  rect: Rect
}

/** Drop position inside the Locked grid. Tiles are in visual (row-major) order. */
export function lockedDropTarget(p: Point, tiles: TileGeom[]): DropTarget {
  if (tiles.length === 0) return { zone: 'locked', index: 0, anchorId: null, edge: 'end' }
  const dy = (t: TileGeom) => (p.y < t.rect.top ? t.rect.top - p.y : p.y > t.rect.bottom ? p.y - t.rect.bottom : 0)
  const min = Math.min(...tiles.map(dy))
  const row = tiles.filter((t) => Math.abs(dy(t) - min) < 0.5)
  for (const t of row) {
    if (p.x < (t.rect.left + t.rect.right) / 2) return { zone: 'locked', index: t.index, anchorId: t.id, edge: 'before' }
  }
  const last = row[row.length - 1]!
  return last.index === tiles.length - 1
    ? { zone: 'locked', index: tiles.length, anchorId: null, edge: 'end' }
    : { zone: 'locked', index: last.index + 1, anchorId: last.id, edge: 'after' }
}

export interface TreeRowGeom {
  id: ID
  rect: Rect
  /** null for top-level rows. */
  parentId: ID | null
  /** Index among its siblings (top level, or inside its parent). */
  index: number
  /** Subpage rows: the parent's index at the top level. */
  parentIndex?: number
  /** Top-level rows. */
  hasChildren: boolean
  collapsed: boolean
  childCount: number
  /** Last subpage of this row (or of this row's parent), for drawing the indicator below a group. */
  lastChildId: ID | null
}

export interface DragInfo {
  id: ID
  /** A tab that has subpages can't become a subpage itself (max depth 2). */
  hasChildren: boolean
}

/**
 * Drop position inside the page tree. Rows are in visual order.
 * Top-level rows split into thirds: top = before, middle = become its subpage (when allowed), bottom = after.
 */
export function treeDropTarget(p: Point, rows: TreeRowGeom[], topCount: number, drag: DragInfo): DropTarget {
  const end: DropTarget = { zone: 'tree', parentId: null, index: topCount, anchorId: null, edge: 'end' }
  if (rows.length === 0) return end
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

  if (row.parentId === null) {
    const nestable = !drag.hasChildren && row.id !== drag.id
    if (nestable && rel >= 1 / 3 && rel <= 2 / 3) {
      return { zone: 'tree', parentId: row.id, index: row.childCount, anchorId: row.id, edge: 'into' }
    }
    const after = nestable ? rel > 2 / 3 : rel > 0.5
    if (!after) return { zone: 'tree', parentId: null, index: row.index, anchorId: row.id, edge: 'before' }
    if (row.hasChildren && !row.collapsed) {
      // Below an open parent: its first subpage, or (for a tab that can't nest) after the whole group.
      return nestable
        ? { zone: 'tree', parentId: row.id, index: 0, anchorId: row.id, edge: 'after' }
        : { zone: 'tree', parentId: null, index: row.index + 1, anchorId: row.lastChildId ?? row.id, edge: 'after' }
    }
    return { zone: 'tree', parentId: null, index: row.index + 1, anchorId: row.id, edge: 'after' }
  }

  // Subpage row.
  if (drag.hasChildren) {
    return {
      zone: 'tree',
      parentId: null,
      index: (row.parentIndex ?? 0) + 1,
      anchorId: row.lastChildId ?? row.id,
      edge: 'after',
    }
  }
  const after = rel > 0.5
  return {
    zone: 'tree',
    parentId: row.parentId,
    index: row.index + (after ? 1 : 0),
    anchorId: row.id,
    edge: after ? 'after' : 'before',
  }
}

type MoveTab = Pick<Tab, 'id' | 'spaceId' | 'parentId' | 'pinned' | 'order'>

const containerKey = (t: { spaceId: ID; pinned: boolean; parentId: ID | null }) =>
  `${t.spaceId}|${t.pinned ? 'p' : 'l'}|${t.pinned ? '' : (t.parentId ?? '')}`

/**
 * Turn a drop target into a `moveTab` payload. Target indices are pre-removal;
 * the result is post-removal. Returns null for no-ops and for moves the tree doesn't allow
 * (nesting under itself, a tab with subpages becoming a subpage or being locked).
 */
export function resolveMove(tabs: MoveTab[], dragId: ID, target: DropTarget): MoveTabTarget | null {
  const tab = tabs.find((t) => t.id === dragId)
  if (!tab) return null
  const hasChildren = tabs.some((t) => t.parentId === dragId)
  if (target.zone === 'space' && target.spaceId === tab.spaceId) return null
  if (target.zone === 'locked' && hasChildren) return null
  if (target.zone === 'tree' && target.parentId !== null && (hasChildren || target.parentId === dragId)) return null

  const dest = {
    spaceId: target.zone === 'space' ? target.spaceId : tab.spaceId,
    pinned: target.zone === 'locked',
    parentId: target.zone === 'tree' ? target.parentId : null,
  }
  const srcKey = containerKey(tab)
  const destKey = containerKey(dest)
  const siblings = tabs.filter((t) => containerKey(t) === srcKey).sort((a, b) => a.order - b.order)
  const srcIndex = siblings.findIndex((t) => t.id === dragId)

  let index =
    target.zone === 'space'
      ? tabs.filter((t) => t.id !== dragId && containerKey(t) === destKey).length
      : target.index
  const same = srcKey === destKey
  if (same && srcIndex < index) index -= 1
  if (same && index === srcIndex) return null

  const out: MoveTabTarget = { parentId: dest.parentId, pinned: dest.pinned, index }
  if (target.zone === 'space') out.spaceId = target.spaceId
  return out
}
