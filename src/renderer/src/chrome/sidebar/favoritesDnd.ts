import type { Point, Rect } from './dnd'

const center = (r: Rect): Point => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 })

/**
 * Insertion slot (0..n) for a pointer over a grid of tiles in reading order: the tile nearest to the pointer
 * (row first, then column), before it when the pointer is left of its centre, after it otherwise.
 */
export function favoriteSlot(p: Point, rects: Rect[]): number {
  if (rects.length === 0) return 0
  let best = 0
  let bestD = Infinity
  rects.forEach((r, i) => {
    const c = center(r)
    // Weight the vertical distance so a pointer in a row picks that row's tile even when a tile in the next row is closer by x.
    const d = Math.abs(p.y - c.y) * 4 + Math.abs(p.x - c.x)
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  return p.x < center(rects[best]!).x ? best : best + 1
}

/** Final index of a tile dragged from `from` to insertion slot `slot` (slots count the tile itself). */
export const finalIndex = (from: number, slot: number): number => (slot > from ? slot - 1 : slot)
