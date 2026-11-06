import { describe, expect, it } from 'vitest'
import {
  lockedDropTarget,
  resolveMove,
  treeDropTarget,
  type TreeRowGeom,
  type TileGeom,
} from '../../../src/renderer/src/chrome/sidebar/dnd'

const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h })

describe('lockedDropTarget', () => {
  // 3 per row, 44px tiles, 8px gap; two rows of 4 tiles total
  const tiles: TileGeom[] = [0, 1, 2, 3].map((i) => ({
    id: `p${i}`,
    index: i,
    rect: rect((i % 3) * 52, Math.floor(i / 3) * 52, 44, 44),
  }))
  it('empty grid appends at 0', () => {
    expect(lockedDropTarget({ x: 5, y: 5 }, [])).toMatchObject({ index: 0, edge: 'end' })
  })
  it('left half of a tile inserts before it', () => {
    expect(lockedDropTarget({ x: 60, y: 10 }, tiles)).toMatchObject({ index: 1, anchorId: 'p1', edge: 'before' })
  })
  it('right of the last tile in a full row inserts after it', () => {
    expect(lockedDropTarget({ x: 400, y: 10 }, tiles)).toMatchObject({ index: 3, anchorId: 'p2', edge: 'after' })
  })
  it('right of the final tile is the end', () => {
    expect(lockedDropTarget({ x: 300, y: 60 }, tiles)).toMatchObject({ index: 4, edge: 'end' })
  })
  it('gap between rows snaps to nearest row', () => {
    expect(lockedDropTarget({ x: 5, y: 48 }, tiles)).toMatchObject({ index: 0, edge: 'before' })
  })
})

describe('treeDropTarget', () => {
  const R = (id: string, top: number, o: Partial<TreeRowGeom>): TreeRowGeom => ({
    id,
    rect: rect(0, top, 200, 30),
    parentId: null,
    index: 0,
    hasChildren: false,
    collapsed: false,
    childCount: 0,
    lastChildId: null,
    ...o,
  })
  // P (open, 2 children c1,c2) | q | r
  const rows: TreeRowGeom[] = [
    R('P', 0, { index: 0, hasChildren: true, childCount: 2, lastChildId: 'c2' }),
    R('c1', 30, { parentId: 'P', index: 0, parentIndex: 0, lastChildId: 'c2' }),
    R('c2', 60, { parentId: 'P', index: 1, parentIndex: 0, lastChildId: 'c2' }),
    R('q', 90, { index: 1 }),
    R('r', 120, { index: 2 }),
  ]
  const plain = { id: 'x', hasChildren: false }
  it('empty tree is the end', () => {
    expect(treeDropTarget({ x: 0, y: 0 }, [], 0, plain)).toMatchObject({ parentId: null, index: 0, edge: 'end' })
  })
  it('top third is before, middle third nests, bottom third is after', () => {
    expect(treeDropTarget({ x: 5, y: 92 }, rows, 3, plain)).toMatchObject({ parentId: null, index: 1, edge: 'before', anchorId: 'q' })
    expect(treeDropTarget({ x: 5, y: 105 }, rows, 3, plain)).toMatchObject({ parentId: 'q', index: 0, edge: 'into' })
    expect(treeDropTarget({ x: 5, y: 118 }, rows, 3, plain)).toMatchObject({ parentId: null, index: 2, edge: 'after', anchorId: 'q' })
  })
  it('nesting appends after existing subpages', () => {
    expect(treeDropTarget({ x: 5, y: 15 }, rows, 3, plain)).toMatchObject({ parentId: 'P', index: 2, edge: 'into' })
  })
  it('a tab with subpages cannot nest: middle falls back to halves', () => {
    const d = { id: 'x', hasChildren: true }
    expect(treeDropTarget({ x: 5, y: 100 }, rows, 3, d)).toMatchObject({ parentId: null, index: 1, edge: 'before' })
    expect(treeDropTarget({ x: 5, y: 110 }, rows, 3, d)).toMatchObject({ parentId: null, index: 2, edge: 'after' })
  })
  it('below an open parent: first subpage, or after the group when it cannot nest', () => {
    expect(treeDropTarget({ x: 5, y: 27 }, rows, 3, plain)).toMatchObject({ parentId: 'P', index: 0, edge: 'after' })
    expect(treeDropTarget({ x: 5, y: 27 }, rows, 3, { id: 'x', hasChildren: true })).toMatchObject({
      parentId: null,
      index: 1,
      anchorId: 'c2',
    })
  })
  it('subpage rows split by halves and stay in their parent', () => {
    expect(treeDropTarget({ x: 5, y: 62 }, rows, 3, plain)).toMatchObject({ parentId: 'P', index: 1, edge: 'before' })
    expect(treeDropTarget({ x: 5, y: 85 }, rows, 3, plain)).toMatchObject({ parentId: 'P', index: 2, edge: 'after' })
  })
  it('dragging a parent over a subpage lands after the group at the top level', () => {
    expect(treeDropTarget({ x: 5, y: 40 }, rows, 3, { id: 'x', hasChildren: true })).toMatchObject({ parentId: null, index: 1, edge: 'after' })
  })
  it('a row cannot nest into itself', () => {
    expect(treeDropTarget({ x: 5, y: 105 }, rows, 3, { id: 'q', hasChildren: false })).toMatchObject({ parentId: null, edge: 'before' })
  })
  it('below everything is the end', () => {
    expect(treeDropTarget({ x: 5, y: 400 }, rows, 3, plain)).toMatchObject({ parentId: null, index: 3, edge: 'end' })
  })
})

describe('resolveMove', () => {
  const t = (id: string, o: Partial<{ spaceId: string; parentId: string | null; pinned: boolean; order: number }>) => ({
    id,
    spaceId: 's1',
    parentId: null,
    pinned: false,
    order: 0,
    ...o,
  })
  const tabs = [
    t('p0', { pinned: true, order: 0 }),
    t('p1', { pinned: true, order: 1 }),
    t('a', { order: 0 }),
    t('b', { order: 1 }),
    t('c', { order: 2 }),
    t('f0', { parentId: 'b', order: 0 }),
    t('f1', { parentId: 'b', order: 1 }),
    t('x', { spaceId: 's2', order: 0 }),
  ]
  const top = (index: number) => ({ zone: 'tree', parentId: null, index, anchorId: null, edge: 'before' }) as const
  const into = (parentId: string, index: number) => ({ zone: 'tree', parentId, index, anchorId: parentId, edge: 'into' }) as const

  it('moving down adjusts for removal', () => {
    expect(resolveMove(tabs, 'a', top(3))).toEqual({ parentId: null, pinned: false, index: 2 })
  })
  it('moving up keeps index', () => {
    expect(resolveMove(tabs, 'c', top(0))).toEqual({ parentId: null, pinned: false, index: 0 })
  })
  it('dropping next to itself is a no-op', () => {
    expect(resolveMove(tabs, 'b', top(1))).toBeNull()
    expect(resolveMove(tabs, 'b', top(2))).toBeNull()
  })
  it('nest under a top-level row', () => {
    expect(resolveMove(tabs, 'a', into('c', 0))).toEqual({ parentId: 'c', pinned: false, index: 0 })
  })
  it('reorder inside a parent', () => {
    expect(resolveMove(tabs, 'f0', into('b', 2))).toEqual({ parentId: 'b', pinned: false, index: 1 })
    expect(resolveMove(tabs, 'f1', into('b', 2))).toBeNull()
  })
  it('a tab with subpages cannot become a subpage', () => {
    expect(resolveMove(tabs, 'b', into('c', 0))).toBeNull()
  })
  it('cannot nest under itself', () => {
    expect(resolveMove(tabs, 'a', into('a', 0))).toBeNull()
  })
  it('subpage out to the top level', () => {
    expect(resolveMove(tabs, 'f0', top(2))).toEqual({ parentId: null, pinned: false, index: 2 })
  })
  it('lock from the tree', () => {
    expect(resolveMove(tabs, 'a', { zone: 'locked', index: 1, anchorId: 'p1', edge: 'before' })).toEqual({
      parentId: null,
      pinned: true,
      index: 1,
    })
  })
  it('a tab with subpages cannot be locked by drop', () => {
    expect(resolveMove(tabs, 'b', { zone: 'locked', index: 0, anchorId: null, edge: 'end' })).toBeNull()
  })
  it('unlock to the tree', () => {
    expect(resolveMove(tabs, 'p0', top(2))).toEqual({ parentId: null, pinned: false, index: 2 })
  })
  it('reorder within the locked grid', () => {
    expect(resolveMove(tabs, 'p0', { zone: 'locked', index: 2, anchorId: null, edge: 'end' })).toEqual({
      parentId: null,
      pinned: true,
      index: 1,
    })
  })
  it('space drop appends top-level and unlocks; same space is a no-op', () => {
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's2' })).toEqual({
      spaceId: 's2',
      parentId: null,
      pinned: false,
      index: 1,
    })
    expect(resolveMove(tabs, 'p0', { zone: 'space', spaceId: 's2' })).toMatchObject({ pinned: false, spaceId: 's2' })
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's1' })).toBeNull()
  })
})
