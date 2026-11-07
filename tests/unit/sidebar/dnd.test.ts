import { describe, expect, it } from 'vitest'
import {
  resolveMove,
  resolveFolderMove,
  treeDropTarget,
  type TreeRowGeom,
} from '../../../src/renderer/src/chrome/sidebar/dnd'

const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h })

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

describe('treeDropTarget with locked rows', () => {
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
  // L0 (locked, open, subpage s1) | L1 (locked) | q (loose)
  const rows: TreeRowGeom[] = [
    R('L0', 0, { locked: true, index: 0, hasChildren: true, childCount: 1, lastChildId: 's1' }),
    R('s1', 30, { locked: true, parentId: 'L0', index: 0, parentIndex: 0, lastChildId: 's1' }),
    R('L1', 60, { locked: true, index: 1 }),
    R('q', 90, { index: 0 }),
  ]
  const plain = { id: 'x', hasChildren: false }
  it('a locked row: top edge locks before, middle nests, bottom locks after', () => {
    expect(treeDropTarget({ x: 5, y: 62 }, rows, 1, plain)).toMatchObject({ zone: 'locked', index: 1, anchorId: 'L1', edge: 'before' })
    expect(treeDropTarget({ x: 5, y: 75 }, rows, 1, plain)).toMatchObject({ zone: 'tree', parentId: 'L1', edge: 'into' })
    expect(treeDropTarget({ x: 5, y: 88 }, rows, 1, plain)).toMatchObject({ zone: 'locked', index: 2, anchorId: 'L1', edge: 'after' })
  })
  it('a locked tab cannot nest under a locked row', () => {
    expect(treeDropTarget({ x: 5, y: 75 }, rows, 1, { id: 'x', hasChildren: false, locked: true })).toMatchObject({ zone: 'locked' })
  })
  it('below an open locked parent: its first subpage, or after the whole group when it cannot nest', () => {
    expect(treeDropTarget({ x: 5, y: 27 }, rows, 1, plain)).toMatchObject({ zone: 'tree', parentId: 'L0', index: 0, edge: 'after' })
    expect(treeDropTarget({ x: 5, y: 27 }, rows, 1, { id: 'x', hasChildren: false, locked: true })).toMatchObject({ zone: 'locked', index: 1, anchorId: 's1' })
  })
  it('a locked tab over a locked subpage lands after its parent group', () => {
    expect(treeDropTarget({ x: 5, y: 40 }, rows, 1, { id: 'x', hasChildren: false, locked: true })).toMatchObject({ zone: 'locked', index: 1, edge: 'after' })
  })
  it('the first loose row is still the top level', () => {
    expect(treeDropTarget({ x: 5, y: 92 }, rows, 1, plain)).toMatchObject({ zone: 'tree', parentId: null, index: 0, edge: 'before' })
  })
  it('a folder drag ignores locked rows', () => {
    expect(treeDropTarget({ x: 5, y: 5 }, rows, 1, { id: 'f', hasChildren: true, isFolder: true })).toMatchObject({ zone: 'tree', parentId: null, index: 0, edge: 'before' })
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
  const top = (index: number) => ({ zone: 'tree', parentId: null, folderId: null, index, anchorId: null, edge: 'before' }) as const
  const into = (parentId: string, index: number) => ({ zone: 'tree', parentId, folderId: null, index, anchorId: parentId, edge: 'into' }) as const

  it('moving down adjusts for removal', () => {
    expect(resolveMove(tabs, 'a', top(3))).toEqual({ folderId: null, parentId: null, pinned: false, index: 2 })
  })
  it('moving up keeps index', () => {
    expect(resolveMove(tabs, 'c', top(0))).toEqual({ folderId: null, parentId: null, pinned: false, index: 0 })
  })
  it('dropping next to itself is a no-op', () => {
    expect(resolveMove(tabs, 'b', top(1))).toBeNull()
    expect(resolveMove(tabs, 'b', top(2))).toBeNull()
  })
  it('nest under a top-level row', () => {
    expect(resolveMove(tabs, 'a', into('c', 0))).toEqual({ folderId: null, parentId: 'c', pinned: false, index: 0 })
  })
  it('reorder inside a parent', () => {
    expect(resolveMove(tabs, 'f0', into('b', 2))).toEqual({ folderId: null, parentId: 'b', pinned: false, index: 1 })
    expect(resolveMove(tabs, 'f1', into('b', 2))).toBeNull()
  })
  it('a tab with subpages cannot become a subpage', () => {
    expect(resolveMove(tabs, 'b', into('c', 0))).toBeNull()
  })
  it('cannot nest under itself', () => {
    expect(resolveMove(tabs, 'a', into('a', 0))).toBeNull()
  })
  it('subpage out to the top level', () => {
    expect(resolveMove(tabs, 'f0', top(2))).toEqual({ folderId: null, parentId: null, pinned: false, index: 2 })
  })
  it('lock from the tree', () => {
    expect(resolveMove(tabs, 'a', { zone: 'locked', index: 1, anchorId: 'p1', edge: 'before' })).toEqual({
      folderId: null,
      parentId: null,
      pinned: true,
      index: 1,
    })
  })
  it('a tab with subpages can be locked by drop (its subpages stay under it)', () => {
    expect(resolveMove(tabs, 'b', { zone: 'locked', index: 0, anchorId: null, edge: 'end' })).toEqual({ folderId: null, parentId: null, pinned: true, index: 0 })
  })
  it('unlock to the tree', () => {
    expect(resolveMove(tabs, 'p0', top(2))).toEqual({ folderId: null, parentId: null, pinned: false, index: 2 })
  })
  it('reorder within the locked grid', () => {
    expect(resolveMove(tabs, 'p0', { zone: 'locked', index: 2, anchorId: null, edge: 'end' })).toEqual({
      folderId: null,
      parentId: null,
      pinned: true,
      index: 1,
    })
  })
  it('space drop appends top-level and unlocks; same space is a no-op', () => {
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's2' })).toEqual({
      spaceId: 's2',
      folderId: null,
      parentId: null,
      pinned: false,
      index: 1,
    })
    expect(resolveMove(tabs, 'p0', { zone: 'space', spaceId: 's2' })).toMatchObject({ pinned: false, spaceId: 's2' })
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's1' })).toBeNull()
  })
})

describe('folders', () => {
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
  // top level: a | F (open, 2 tabs m1 m2) | b
  const rows: TreeRowGeom[] = [
    R('a', 0, { index: 0, topId: 'a', topIndex: 0 }),
    R('F', 30, { kind: 'folder', index: 1, childCount: 2, topId: 'F', topIndex: 1 }),
    R('m1', 60, { folderId: 'F', index: 0, topId: 'F', topIndex: 1 }),
    R('m2', 90, { folderId: 'F', index: 1, topId: 'F', topIndex: 1 }),
    R('b', 120, { index: 2, topId: 'b', topIndex: 2 }),
  ]
  const plain = { id: 'x', hasChildren: false }
  it('middle of a folder header drops into it, at the end of its tabs', () => {
    expect(treeDropTarget({ x: 5, y: 45 }, rows, 3, plain)).toMatchObject({ folderId: 'F', parentId: null, index: 2, edge: 'into' })
  })
  it('below an open folder header: first slot inside; above: before the folder', () => {
    expect(treeDropTarget({ x: 5, y: 58 }, rows, 3, plain)).toMatchObject({ folderId: 'F', index: 0, edge: 'after' })
    expect(treeDropTarget({ x: 5, y: 32 }, rows, 3, plain)).toMatchObject({ folderId: null, index: 1, edge: 'before' })
  })
  it('rows inside a folder keep the folder id', () => {
    expect(treeDropTarget({ x: 5, y: 92 }, rows, 3, plain)).toMatchObject({ folderId: 'F', parentId: null, index: 1, edge: 'before' })
  })
  it('a folder being dragged only reorders at the top level', () => {
    const d = { id: 'F', hasChildren: true, isFolder: true }
    expect(treeDropTarget({ x: 5, y: 100 }, rows, 3, d)).toMatchObject({ folderId: null, parentId: null, index: 2, edge: 'after', anchorId: 'F' })
    expect(treeDropTarget({ x: 5, y: 5 }, rows, 3, d)).toMatchObject({ index: 0, edge: 'before' })
  })
  it('resolveFolderMove adjusts for removal and ignores no-ops', () => {
    const order = ['a', 'F', 'b']
    expect(resolveFolderMove(order, 'F', { zone: 'tree', parentId: null, folderId: null, index: 3, anchorId: null, edge: 'end' })).toBe(2)
    expect(resolveFolderMove(order, 'F', { zone: 'tree', parentId: null, folderId: null, index: 0, anchorId: 'a', edge: 'before' })).toBe(0)
    expect(resolveFolderMove(order, 'F', { zone: 'tree', parentId: null, folderId: null, index: 2, anchorId: 'F', edge: 'after' })).toBeNull()
  })
  it('resolveMove: into a folder, out of a folder, within top-level order that includes folders', () => {
    const t = (id: string, o: object) => ({ id, spaceId: 's', parentId: null, pinned: false, order: 0, folderId: null, ...o })
    const tabs = [t('a', { order: 0 }), t('b', { order: 2 }), t('m1', { folderId: 'F', order: 0 })]
    const topOrder = ['a', 'F', 'b']
    expect(resolveMove(tabs, 'a', { zone: 'tree', parentId: null, folderId: 'F', index: 1, anchorId: 'F', edge: 'into' }, { topOrder })).toEqual({ parentId: null, folderId: 'F', pinned: false, index: 1 })
    expect(resolveMove(tabs, 'm1', { zone: 'tree', parentId: null, folderId: null, index: 0, anchorId: 'a', edge: 'before' }, { topOrder })).toEqual({ parentId: null, folderId: null, pinned: false, index: 0 })
    // b is at top-level index 2 (after the folder); dropping before 'a' keeps index 0.
    expect(resolveMove(tabs, 'b', { zone: 'tree', parentId: null, folderId: null, index: 0, anchorId: 'a', edge: 'before' }, { topOrder })).toEqual({ parentId: null, folderId: null, pinned: false, index: 0 })
    // a dropped just after itself/the folder boundary: index 1 -> post-removal 0 = no-op
    expect(resolveMove(tabs, 'a', { zone: 'tree', parentId: null, folderId: null, index: 1, anchorId: 'a', edge: 'after' }, { topOrder })).toBeNull()
  })
})
