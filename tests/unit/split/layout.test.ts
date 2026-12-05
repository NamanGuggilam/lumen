import { describe, expect, it } from 'vitest'
import type { SplitLayout } from '../../../src/shared/model'
import {
  addPane,
  edgeDropTarget,
  gridRows,
  paneRects,
  placePanes,
  removePane,
  resize,
  resizeRows,
  sanitize,
  swap,
  visiblePaneCount,
} from '../../../src/main/split/layout'

const content = { x: 10, y: 20, width: 1400, height: 700 }
const mk = (ids: string[], sizes?: number[]): SplitLayout => ({
  spaceId: 's',
  tabIds: ids,
  sizes: sizes ?? ids.map(() => 1 / ids.length),
})
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('paneRects', () => {
  // (Three and four panes form two rows now; one row is what a window too short for two rows still gives.)
  it.each([2])('tiles %i panes exactly with 8px gaps', (n) => {
    const rects = paneRects(content, mk(Array.from({ length: n }, (_, i) => `t${i}`)))
    expect(rects).toHaveLength(n)
    expect(rects[0]!.x).toBe(content.x)
    for (let i = 0; i < n - 1; i++) expect(rects[i + 1]!.x - (rects[i]!.x + rects[i]!.width)).toBe(8)
    const last = rects[n - 1]!
    expect(last.x + last.width).toBe(content.x + content.width)
    rects.forEach((r) => {
      expect(r.y).toBe(20)
      expect(r.height).toBe(700)
    })
  })

  it('honours sizes and a custom gap', () => {
    const [a, b] = paneRects({ x: 0, y: 0, width: 1000, height: 10 }, mk(['a', 'b'], [0.25, 0.75]), 10)
    expect(a!.width).toBe(248) // 0.25 * 990
    expect(b!.x).toBe(258)
    expect(b!.width).toBe(742)
  })

  it('falls back to fewer panes when too narrow (first k shown)', () => {
    expect(visiblePaneCount(1100, 4)).toBe(3) // 3*280+16=856 fits, 4*280+24=1144 does not
    expect(visiblePaneCount(567, 2)).toBe(1)
    expect(visiblePaneCount(568, 2)).toBe(2)
    expect(visiblePaneCount(100, 3)).toBe(1)
    // Too short for two rows, so 3 panes stay in one row and the first 2 show.
    const rects = paneRects({ ...content, width: 700, height: 300 }, mk(['a', 'b', 'c']))
    expect(rects).toHaveLength(2)
    expect(rects[1]!.x + rects[1]!.width).toBe(10 + 700)
    const one = paneRects({ ...content, width: 300 }, mk(['a', 'b']))
    expect(one).toHaveLength(1)
    expect(one[0]!.width).toBe(300)
  })

  it('returns [] for an empty split', () => {
    expect(paneRects(content, mk([]))).toEqual([])
  })
})

describe('resize', () => {
  it('moves the gutter and keeps sum 1', () => {
    const r = resize(mk(['a', 'b']), 0, 100, 1008)
    expect(r.sizes[0]!).toBeCloseTo(0.5 + 100 / 1000)
    expect(sum(r.sizes)).toBeCloseTo(1)
  })
  it('clamps both panes to minPane', () => {
    const r = resize(mk(['a', 'b', 'c']), 1, 5000, 1200)
    const avail = 1200 - 16
    expect(r.sizes[1]! * avail).toBeCloseTo(avail - 280 - 0.3333333 * avail, 0)
    expect(r.sizes[2]! * avail).toBeCloseTo(280)
    expect(r.sizes[0]!).toBeCloseTo(1 / 3)
    const l = resize(mk(['a', 'b']), 0, -5000, 1008)
    expect(l.sizes[0]! * 1000).toBeCloseTo(280)
  })
  it('ignores bad gutter indexes', () => {
    const s = mk(['a', 'b'])
    expect(resize(s, 1, 10, 1000)).toBe(s)
    expect(resize(s, -1, 10, 1000)).toBe(s)
  })
  it('splits evenly when the minimum cannot be met', () => {
    const r = resize(mk(['a', 'b']), 0, 500, 400)
    expect(r.sizes[0]!).toBeCloseTo(0.5)
  })
})

describe('swap', () => {
  it('swaps ids and sizes together', () => {
    const r = swap(mk(['a', 'b', 'c'], [0.2, 0.3, 0.5]), 'a', 'c')
    expect(r.tabIds).toEqual(['c', 'b', 'a'])
    expect(r.sizes).toEqual([0.5, 0.3, 0.2])
  })
  it('no-ops for unknown or same ids', () => {
    const s = mk(['a', 'b'])
    expect(swap(s, 'a', 'x')).toBe(s)
    expect(swap(s, 'a', 'a')).toBe(s)
  })
})

describe('addPane / removePane', () => {
  it('starts a layout from null', () => {
    expect(addPane(null, 'a', 'left', 's')).toEqual({ spaceId: 's', tabIds: ['a'], sizes: [1] })
  })
  it('adds on the requested edge with a fair share', () => {
    const two = addPane(addPane(null, 'a', 'left', 's'), 'b', 'right', 's')
    expect(two.tabIds).toEqual(['a', 'b'])
    expect(two.sizes[1]!).toBeCloseTo(0.5)
    const three = addPane(two, 'c', 'left', 's')
    expect(three.tabIds).toEqual(['c', 'a', 'b'])
    expect(three.sizes[0]!).toBeCloseTo(1 / 3)
    expect(sum(three.sizes)).toBeCloseTo(1)
  })
  it('moves an existing tab to the edge and caps at 8', () => {
    const s = mk(['a', 'b', 'c'])
    expect(addPane(s, 'a', 'right', 's').tabIds).toEqual(['b', 'c', 'a'])
    const four = mk(['a', 'b', 'c', 'd'])
    expect(addPane(four, 'e', 'left', 's').tabIds).toEqual(['e', 'a', 'b', 'c', 'd'])
    const eight = mk(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
    expect(addPane(eight, 'i', 'left', 's')).toBe(eight)
  })
  it('removes and renormalises; null when one remains', () => {
    const r = removePane(mk(['a', 'b', 'c'], [0.5, 0.25, 0.25]), 'a')!
    expect(r.tabIds).toEqual(['b', 'c'])
    expect(r.sizes).toEqual([0.5, 0.5])
    expect(removePane(mk(['a', 'b']), 'b')).toBeNull()
  })
})

describe('sanitize', () => {
  it('drops missing tabs and renormalises', () => {
    const r = sanitize(mk(['a', 'x', 'b'], [0.2, 0.5, 0.3]), new Set(['a', 'b']))!
    expect(r.tabIds).toEqual(['a', 'b'])
    expect(r.sizes[0]!).toBeCloseTo(0.4)
    expect(sum(r.sizes)).toBeCloseTo(1)
  })
  it('returns null under 2 panes, dedupes, repairs bad sizes', () => {
    expect(sanitize(mk(['a', 'x']), ['a'])).toBeNull()
    expect(sanitize(mk(['a', 'a', 'b']), ['a', 'b'])!.tabIds).toEqual(['a', 'b'])
    const bad = sanitize({ spaceId: 's', tabIds: ['a', 'b'], sizes: [1] }, ['a', 'b'])!
    expect(bad.sizes).toEqual([0.5, 0.5])
  })
})

describe('edgeDropTarget', () => {
  const r = { x: 100, y: 50, width: 1000, height: 600 }
  it('detects outer 20%', () => {
    expect(edgeDropTarget({ x: 150, y: 300 }, r)).toBe('left')
    expect(edgeDropTarget({ x: 300, y: 300 }, r)).toBe('left')
    expect(edgeDropTarget({ x: 900, y: 300 }, r)).toBe('right')
    expect(edgeDropTarget({ x: 1090, y: 300 }, r)).toBe('right')
    expect(edgeDropTarget({ x: 600, y: 300 }, r)).toBeNull()
  })
  it('is null outside the page area', () => {
    expect(edgeDropTarget({ x: 50, y: 300 }, r)).toBeNull()
    expect(edgeDropTarget({ x: 150, y: 10 }, r)).toBeNull()
    expect(edgeDropTarget({ x: 1200, y: 300 }, r)).toBeNull()
  })
})

describe('grid (5-8 panes)', () => {
  const wide = { x: 0, y: 0, width: 1400, height: 800 }
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`)

  it('two panes side by side; three = two over one; four = 2 x 2; five = 3 + 2', () => {
    expect(gridRows(wide, 2)).toEqual([{ start: 0, count: 2 }])
    expect(gridRows(wide, 3)).toEqual([
      { start: 0, count: 2 },
      { start: 2, count: 1 },
    ])
    expect(gridRows(wide, 4)).toEqual([
      { start: 0, count: 2 },
      { start: 2, count: 2 },
    ])
    expect(gridRows(wide, 5)).toEqual([
      { start: 0, count: 3 },
      { start: 3, count: 2 },
    ])
  })

  it('the third pane takes the whole bottom row', () => {
    const placed = placePanes(wide, mk(ids(3)))
    expect(placed.map((p) => p.row)).toEqual([0, 0, 1])
    expect(placed[2]!.rect).toMatchObject({ x: 0, width: 1400 })
    expect(placed[0]!.rect.width + 8 + placed[1]!.rect.width).toBe(1400)
    expect(placed[2]!.rect.y).toBe(placed[0]!.rect.height + 8)
  })

  it.each([3, 4, 5, 6, 7, 8])('places %i panes in two rows that tile the area', (n) => {
    const placed = placePanes({ ...wide, width: 1200 }, mk(ids(n)))
    expect(placed).toHaveLength(n)
    const top = placed.filter((p) => p.row === 0)
    const bottom = placed.filter((p) => p.row === 1)
    expect(top).toHaveLength(Math.ceil(n / 2))
    expect(bottom).toHaveLength(Math.floor(n / 2))
    expect(top[0]!.rect.y).toBe(0)
    expect(bottom[0]!.rect.y).toBe(top[0]!.rect.height + 8)
    expect(bottom[0]!.rect.y + bottom[0]!.rect.height).toBe(800)
    for (const row of [top, bottom]) {
      const last = row[row.length - 1]!.rect
      expect(row[0]!.rect.x).toBe(0)
      expect(last.x + last.width).toBe(1200)
    }
    expect(placed.map((p) => p.index)).toEqual(ids(n).map((_, i) => i))
  })

  it('resizes columns within one row only, and the row gutter', () => {
    const split = mk(ids(6))
    const rows = gridRows({ ...wide, width: 1200 }, 6)
    const r = resize(split, 3, 100, 1200, 8, 280, rows[1])
    expect(r.sizes.slice(0, 3)).toEqual(split.sizes.slice(0, 3))
    expect(r.sizes[3]!).toBeGreaterThan(r.sizes[4]!)
    // A gutter across the row boundary is not a gutter.
    expect(resize(split, 2, 100, 1200, 8, 280, rows[0])).toBe(split)
    const rr = resizeRows(split, 100, 800)
    expect(rr.rowSize!).toBeCloseTo(0.5 + 100 / 792)
    expect(resizeRows(split, 5000, 800).rowSize!).toBeCloseTo(1 - 200 / 792)
    const placed = placePanes({ ...wide, width: 1200 }, rr)
    expect(placed[0]!.rect.height).toBe(Math.round(rr.rowSize! * 792))
  })

  it('stays in one row when the window is too short for two', () => {
    expect(gridRows({ x: 0, y: 0, width: 600, height: 300 }, 6)).toEqual([{ start: 0, count: 6 }])
  })
})
