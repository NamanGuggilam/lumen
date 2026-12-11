import { describe, expect, it } from 'vitest'
import { buildStrip, departed, dropMove, familyColor, withLeaving, groupable, rangeOfIds, rangeSelection, savedFolders, type StripSource } from '../../src/shared/tabStrip'
import type { Folder, TabView } from '../../src/shared/model'

const tab = (id: string, extra: Partial<TabView> = {}) => ({ id, title: id, url: `https://${id}.test/`, pinned: false, ...extra }) as TabView
const folder = (id: string, extra: Partial<Folder> = {}): Folder => ({ id, spaceId: 's', name: id, collapsed: false, order: 0, ...extra })
const node = (id: string, children: string[] = [], extra: Partial<TabView> = {}) => ({ tab: tab(id, extra), children: children.map((c) => tab(c)) })
const fold = (f: Folder, ids: string[]) => ({ kind: 'folder' as const, node: { folder: f, nodes: ids.map((i) => node(i)), tabCount: ids.length } })
const show = (v: StripSource) => buildStrip(v).map((e) => (e.kind === 'family' ? `{${e.parent.id}${e.open ? '' : ' closed'} ${e.count}}` : e.kind === 'chip' ? `[${e.folder.id}${e.open ? '' : ' closed'} ${e.count}]` : `${e.locked ? '*' : ''}${e.child ? '>' : ''}${e.tab.id}${e.group ? `@${e.group.id}` : ''}`))

describe('buildStrip', () => {
  it('locked tabs first (icon only), then loose tabs with their subpages', () => {
    expect(show({ lockedNodes: [node('mail', [], { pinned: true })], items: [{ kind: 'tab', node: node('a', ['a1', 'a2']) }, { kind: 'tab', node: node('b') }] })).toEqual(['*mail', '{a 3}', 'a@family:a', '>a1@family:a', '>a2@family:a', 'b'])
  })
  it('a tab with subpages is a group of its own; collapsed, only its chip is in the bar', () => {
    expect(show({ lockedNodes: [], items: [{ kind: 'tab', node: node('a', ['a1'], { collapsed: true }) }] })).toEqual(['{a closed 2}'])
    const fam = buildStrip({ lockedNodes: [], items: [{ kind: 'tab', node: node('a', ['a1']) }] })
    const chip = fam[0]!
    const parent = fam[1]!
    const child = fam[2]!
    expect(chip.kind === 'family' && chip.color).toBe(familyColor('a'))
    expect(parent.kind === 'tab' && [parent.family, parent.child, parent.group?.color]).toEqual([true, false, familyColor('a')])
    expect(child.kind === 'tab' && [child.family, child.child]).toEqual([true, true])
    // Inside a real group or a locked tab, subpages stay subpages (no group inside a group).
    const g = folder('g', { group: true })
    expect(show({ lockedNodes: [node('m', ['m1'], { pinned: true })], items: [{ kind: 'folder', node: { folder: g, nodes: [node('x', ['x1'])], tabCount: 2 } }] })).toEqual(['*m', '>m1', '[g 2]', 'x@g', '>x1@g'])
  })
  it('a tab group is always in the bar: chip and tabs when expanded, chip alone when collapsed', () => {
    const g = folder('g', { group: true, color: '#8a9a7b' })
    expect(show({ lockedNodes: [], items: [{ kind: 'tab', node: node('a') }, fold(g, ['x', 'y'])] })).toEqual(['a', '[g 2]', 'x@g', 'y@g'])
    expect(show({ lockedNodes: [], items: [fold({ ...g, collapsed: true }, ['x', 'y']), { kind: 'tab', node: node('a') }] })).toEqual(['[g closed 2]', 'a'])
    const e = buildStrip({ lockedNodes: [], items: [fold(g, ['x'])] })[1]!
    expect(e.kind === 'tab' && e.group).toEqual({ id: 'g', color: '#8a9a7b' })
  })
  it('a saved folder is in the bar only while it is open in the sidebar', () => {
    expect(show({ lockedNodes: [], items: [fold(folder('f', { collapsed: true }), ['x']), { kind: 'tab', node: node('a') }] })).toEqual(['a'])
    expect(show({ lockedNodes: [], items: [fold(folder('f'), ['x']), { kind: 'tab', node: node('a') }] })).toEqual(['[f 1]', 'x@f', 'a'])
  })
})

describe('savedFolders', () => {
  it('keeps saved folders, drops loose tabs and tab groups', () => {
    const items = [{ kind: 'tab' as const, node: node('a') }, fold(folder('f'), []), fold(folder('g', { group: true }), [])]
    expect(savedFolders(items).map((i) => (i.node as { folder: Folder }).folder.id)).toEqual(['f'])
  })
})

describe('dropMove', () => {
  const g = folder('g', { group: true })
  const view: StripSource = { lockedNodes: [], items: [{ kind: 'tab', node: node('a') }, fold(g, ['x', 'y']), { kind: 'tab', node: node('b', ['b1']) }, { kind: 'tab', node: node('c') }] }
  it('at the top level: the index among loose tabs and folders, allowing for the dragged tab leaving', () => {
    expect(dropMove(view, 'c', { targetId: 'a', edge: 'before' })).toEqual({ folderId: null, index: 0 })
    expect(dropMove(view, 'a', { targetId: 'c', edge: 'after' })).toEqual({ folderId: null, index: 3 }) // a left slot 0
    expect(dropMove(view, 'c', { targetId: 'b', edge: 'after' })).toEqual({ folderId: null, index: 3 })
    expect(dropMove(view, 'a', { targetId: 'b1', edge: 'before' })).toEqual({ folderId: null, index: 1 }) // a subpage stands for its parent
  })
  it('onto a grouped tab: into that group at its position', () => {
    expect(dropMove(view, 'a', { targetId: 'y', edge: 'before' })).toEqual({ folderId: 'g', index: 1 })
    expect(dropMove(view, 'x', { targetId: 'y', edge: 'after' })).toEqual({ folderId: 'g', index: 1 }) // x left slot 0
    expect(dropMove(view, 'y', { targetId: 'x', edge: 'before' })).toEqual({ folderId: 'g', index: 0 })
  })
  it('null for a target that is not in the bar', () => {
    expect(dropMove(view, 'a', { targetId: 'nope', edge: 'before' })).toBeNull()
  })
})

describe('range selection', () => {
  const g = folder('g', { group: true })
  const entries = buildStrip({ lockedNodes: [node('lock', [], { pinned: true })], items: [{ kind: 'tab', node: node('a', ['a1']) }, fold(g, ['x', 'y']), { kind: 'tab', node: node('b') }] })
  it('every tab from the anchor to the clicked one, in bar order, either direction, skipping chips', () => {
    expect(rangeSelection(entries, 'a', 'y')).toEqual(['a', 'a1', 'x', 'y'])
    expect(rangeSelection(entries, 'b', 'x')).toEqual(['x', 'y', 'b'])
    expect(rangeSelection(entries, 'a', 'a')).toEqual(['a'])
  })
  it('no usable anchor: just the clicked tab; an unknown tab: nothing', () => {
    expect(rangeSelection(entries, null, 'x')).toEqual(['x'])
    expect(rangeSelection(entries, 'gone', 'x')).toEqual(['x'])
    expect(rangeSelection(entries, 'a', 'nope')).toEqual([])
  })
  it('locked tabs and subpages are left out of what gets grouped', () => {
    expect(groupable(entries, new Set(['lock', 'a', 'a1', 'x', 'b']))).toEqual(['a', 'x', 'b'])
  })
})

describe('rangeOfIds (the sidebar list uses the same rule)', () => {
  it('takes the run between the anchor and the clicked id, either way round', () => {
    const ids = ['a', 'b', 'c', 'd']
    expect(rangeOfIds(ids, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeOfIds(ids, 'd', 'a')).toEqual(['a', 'b', 'c', 'd'])
    expect(rangeOfIds(ids, null, 'c')).toEqual(['c'])
    expect(rangeOfIds(ids, 'gone', 'c')).toEqual(['c'])
    expect(rangeOfIds(ids, 'a', 'gone')).toEqual([])
  })
})

describe('leaving tabs (kept drawn while they shrink away)', () => {
  const id = (x: string) => x
  it('finds what has gone and what was before it, nearest first', () => {
    expect(departed(['a', 'b', 'c', 'd'], ['a', 'd'], id)).toEqual([
      { item: 'b', key: 'b', before: ['a'] },
      { item: 'c', key: 'c', before: ['b', 'a'] },
    ])
    expect(departed(['a', 'b'], ['a', 'b', 'c'], id)).toEqual([])
  })
  it('puts them back in place, in their old order', () => {
    const show = (now: string[], gone: ReturnType<typeof departed<string>>) => withLeaving(now, gone, id).map((o) => (o.leaving ? `(${o.key})` : o.key))
    // A collapsed group: its tabs stay after the chip, in order.
    expect(show(['a', 'chip', 'z'], departed(['a', 'chip', 'x', 'y', 'z'], ['a', 'chip', 'z'], id))).toEqual(['a', 'chip', '(x)', '(y)', 'z'])
    // The first tab closed: it stays first. One that came back is not drawn twice.
    expect(show(['b'], departed(['a', 'b'], ['b'], id))).toEqual(['(a)', 'b'])
    expect(show(['a', 'b'], [{ item: 'a', key: 'a', before: [] }])).toEqual(['a', 'b'])
    // Its neighbour went too, earlier: it falls back to the nearest thing still drawn.
    expect(show(['a', 'd'], [{ item: 'c', key: 'c', before: ['b', 'a'] }])).toEqual(['a', '(c)', 'd'])
  })
})

describe('tabAge', () => {
  const DAY = 86_400_000
  const now = 100 * DAY
  it('is 0 until the tab has gone the set days without a visit, then rises evenly to 1 at four times that', async () => {
    const { tabAge } = await import('../../src/shared/tabStrip')
    expect(tabAge(now, now, 2)).toBe(0)
    expect(tabAge(now - 2 * DAY, now, 2)).toBe(0)
    expect(tabAge(now - 5 * DAY, now, 2)).toBeCloseTo(0.5)
    expect(tabAge(now - 8 * DAY, now, 2)).toBe(1)
    expect(tabAge(now - 80 * DAY, now, 2)).toBe(1)
    expect(tabAge(now + DAY, now, 2)).toBe(0) // a clock that went back
  })
})
