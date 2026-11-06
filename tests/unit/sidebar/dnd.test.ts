import { describe, expect, it } from 'vitest'
import {
  listDropTarget,
  pinnedDropTarget,
  resolveMove,
  type ListRowGeom,
  type TileGeom,
} from '../../../src/renderer/src/chrome/sidebar/dnd'

const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h })

describe('pinnedDropTarget', () => {
  // 3 per row, 44px tiles, 8px gap; two rows of 4 tiles total
  const tiles: TileGeom[] = [0, 1, 2, 3].map((i) => ({
    id: `p${i}`,
    index: i,
    rect: rect((i % 3) * 52, Math.floor(i / 3) * 52, 44, 44),
  }))
  it('empty grid appends at 0', () => {
    expect(pinnedDropTarget({ x: 5, y: 5 }, [])).toMatchObject({ index: 0, edge: 'end' })
  })
  it('left half of a tile inserts before it', () => {
    expect(pinnedDropTarget({ x: 60, y: 10 }, tiles)).toMatchObject({ index: 1, anchorId: 'p1', edge: 'before' })
  })
  it('right of the last tile in a full row inserts after it', () => {
    expect(pinnedDropTarget({ x: 400, y: 10 }, tiles)).toMatchObject({ index: 3, anchorId: 'p2', edge: 'after' })
  })
  it('right of the final tile is the end', () => {
    expect(pinnedDropTarget({ x: 300, y: 60 }, tiles)).toMatchObject({ index: 4, edge: 'end' })
  })
  it('gap between rows snaps to nearest row', () => {
    expect(pinnedDropTarget({ x: 5, y: 48 }, tiles)).toMatchObject({ index: 0, edge: 'before' })
  })
})

describe('listDropTarget', () => {
  const rows: ListRowGeom[] = [
    { id: 'f1', kind: 'folder', rect: rect(0, 0, 200, 32), folderId: null, index: 0, count: 2, collapsed: false },
    { id: 'a', kind: 'tab', rect: rect(0, 32, 200, 32), folderId: 'f1', index: 0 },
    { id: 'b', kind: 'tab', rect: rect(0, 64, 200, 32), folderId: 'f1', index: 1 },
    { id: 'c', kind: 'tab', rect: rect(0, 96, 200, 32), folderId: null, index: 0 },
    { id: 'd', kind: 'tab', rect: rect(0, 128, 200, 32), folderId: null, index: 1 },
  ]
  it('empty list is loose end', () => {
    expect(listDropTarget({ x: 0, y: 0 }, [], 0)).toMatchObject({ folderId: null, index: 0, edge: 'end' })
  })
  it('top half of a loose row inserts before', () => {
    expect(listDropTarget({ x: 5, y: 100 }, rows, 2)).toMatchObject({ folderId: null, index: 0, edge: 'before', anchorId: 'c' })
  })
  it('bottom half inserts after', () => {
    expect(listDropTarget({ x: 5, y: 156 }, rows, 2)).toMatchObject({ folderId: null, index: 2, edge: 'after', anchorId: 'd' })
  })
  it('rows inside a folder use folder index', () => {
    expect(listDropTarget({ x: 5, y: 90 }, rows, 2)).toMatchObject({ folderId: 'f1', index: 2, edge: 'after' })
  })
  it('folder header drops into the folder start (open) or end (collapsed)', () => {
    expect(listDropTarget({ x: 5, y: 10 }, rows, 2)).toMatchObject({ folderId: 'f1', index: 0, edge: 'into' })
    const collapsed = [{ ...rows[0]!, collapsed: true }]
    expect(listDropTarget({ x: 5, y: 10 }, collapsed, 0)).toMatchObject({ folderId: 'f1', index: 2, edge: 'into' })
  })
  it('below everything is the loose end', () => {
    expect(listDropTarget({ x: 5, y: 400 }, rows, 2)).toMatchObject({ folderId: null, index: 2, edge: 'end' })
  })
  it('above the first row targets it', () => {
    expect(listDropTarget({ x: 5, y: -10 }, rows, 2)).toMatchObject({ anchorId: 'f1', edge: 'into' })
  })
})

describe('resolveMove', () => {
  const t = (id: string, o: Partial<{ spaceId: string; folderId: string | null; pinned: boolean; order: number }>) => ({
    id,
    spaceId: 's1',
    folderId: null,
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
    t('f0', { folderId: 'F', order: 0 }),
    t('x', { spaceId: 's2', order: 0 }),
  ]
  const list = (index: number, folderId: string | null = null) =>
    ({ zone: 'list', folderId, index, anchorId: null, edge: 'before' }) as const

  it('moving down adjusts for removal', () => {
    expect(resolveMove(tabs, 'a', list(3))).toEqual({ folderId: null, pinned: false, index: 2 })
  })
  it('moving up keeps index', () => {
    expect(resolveMove(tabs, 'c', list(0))).toEqual({ folderId: null, pinned: false, index: 0 })
  })
  it('dropping next to itself is a no-op', () => {
    expect(resolveMove(tabs, 'b', list(1))).toBeNull()
    expect(resolveMove(tabs, 'b', list(2))).toBeNull()
  })
  it('into a folder', () => {
    expect(resolveMove(tabs, 'a', list(1, 'F'))).toEqual({ folderId: 'F', pinned: false, index: 1 })
  })
  it('out of a folder to loose list', () => {
    expect(resolveMove(tabs, 'f0', list(1))).toEqual({ folderId: null, pinned: false, index: 1 })
  })
  it('pin from list', () => {
    expect(resolveMove(tabs, 'b', { zone: 'pinned', index: 1, anchorId: 'p1', edge: 'before' })).toEqual({
      folderId: null,
      pinned: true,
      index: 1,
    })
  })
  it('unpin to list', () => {
    expect(resolveMove(tabs, 'p0', list(2))).toEqual({ folderId: null, pinned: false, index: 2 })
  })
  it('reorder within pinned', () => {
    expect(resolveMove(tabs, 'p0', { zone: 'pinned', index: 2, anchorId: null, edge: 'end' })).toEqual({
      folderId: null,
      pinned: true,
      index: 1,
    })
  })
  it('space drop appends loose and unpins; same space is a no-op', () => {
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's2' })).toEqual({
      spaceId: 's2',
      folderId: null,
      pinned: false,
      index: 1,
    })
    expect(resolveMove(tabs, 'p0', { zone: 'space', spaceId: 's2' })).toMatchObject({ pinned: false, spaceId: 's2' })
    expect(resolveMove(tabs, 'a', { zone: 'space', spaceId: 's1' })).toBeNull()
  })
})
