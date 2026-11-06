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
  | { zone: 'pinned'; index: number; anchorId: ID | null; edge: 'before' | 'after' | 'end' }
  | { zone: 'list'; folderId: ID | null; index: number; anchorId: ID | null; edge: 'before' | 'after' | 'into' | 'end' }
  | { zone: 'space'; spaceId: ID }

export interface TileGeom {
  id: ID
  index: number
  rect: Rect
}

/** Drop position inside the pinned grid. Tiles are in visual (row-major) order. */
export function pinnedDropTarget(p: Point, tiles: TileGeom[]): DropTarget {
  if (tiles.length === 0) return { zone: 'pinned', index: 0, anchorId: null, edge: 'end' }
  const dy = (t: TileGeom) => (p.y < t.rect.top ? t.rect.top - p.y : p.y > t.rect.bottom ? p.y - t.rect.bottom : 0)
  const min = Math.min(...tiles.map(dy))
  const row = tiles.filter((t) => Math.abs(dy(t) - min) < 0.5)
  for (const t of row) {
    if (p.x < (t.rect.left + t.rect.right) / 2) return { zone: 'pinned', index: t.index, anchorId: t.id, edge: 'before' }
  }
  const last = row[row.length - 1]!
  return last.index === tiles.length - 1
    ? { zone: 'pinned', index: tiles.length, anchorId: null, edge: 'end' }
    : { zone: 'pinned', index: last.index + 1, anchorId: last.id, edge: 'after' }
}

export interface ListRowGeom {
  id: ID
  kind: 'tab' | 'folder'
  rect: Rect
  /** Containing folder for tab rows; null for loose tabs and folder headers. */
  folderId: ID | null
  /** Index inside its container (tab rows only). */
  index: number
  collapsed?: boolean
  /** Number of tabs in the folder (folder rows only). */
  count?: number
}

/** Drop position inside the tab list. Rows are in visual order. */
export function listDropTarget(p: Point, rows: ListRowGeom[], looseCount: number): DropTarget {
  const end: DropTarget = { zone: 'list', folderId: null, index: looseCount, anchorId: null, edge: 'end' }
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
  if (row.kind === 'folder') {
    return { zone: 'list', folderId: row.id, index: row.collapsed ? (row.count ?? 0) : 0, anchorId: row.id, edge: 'into' }
  }
  const after = p.y > (row.rect.top + row.rect.bottom) / 2
  return {
    zone: 'list',
    folderId: row.folderId,
    index: row.index + (after ? 1 : 0),
    anchorId: row.id,
    edge: after ? 'after' : 'before',
  }
}

type MoveTab = Pick<Tab, 'id' | 'spaceId' | 'folderId' | 'pinned' | 'order'>

const containerKey = (t: { spaceId: ID; pinned: boolean; folderId: ID | null }) =>
  `${t.spaceId}|${t.pinned ? 'p' : 'l'}|${t.pinned ? '' : (t.folderId ?? '')}`

/**
 * Turn a drop target into a `moveTab` payload. Target indices are pre-removal;
 * the result is post-removal. Returns null for no-ops.
 */
export function resolveMove(tabs: MoveTab[], dragId: ID, target: DropTarget): MoveTabTarget | null {
  const tab = tabs.find((t) => t.id === dragId)
  if (!tab) return null
  if (target.zone === 'space' && target.spaceId === tab.spaceId) return null
  const dest = {
    spaceId: target.zone === 'space' ? target.spaceId : tab.spaceId,
    pinned: target.zone === 'pinned',
    folderId: target.zone === 'list' ? target.folderId : null,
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

  const out: MoveTabTarget = { folderId: dest.folderId, pinned: dest.pinned, index }
  if (target.zone === 'space') out.spaceId = target.spaceId
  return out
}
