import { describe, expect, it } from 'vitest'
import { assertDense, makeModel } from './helpers'

describe('Quick Search lifecycle', () => {
  it('is created lazily, outside the user Spaces, and entering remembers the previous Space', () => {
    const { model } = makeModel()
    const before = model.spaces.map((s) => s.id)
    expect(model.quickSpace()).toBeUndefined()
    const r = model.toggleQuick()
    expect(r.entered).toBe(true)
    const q = model.quickSpace()!
    expect(q.kind).toBe('quick')
    expect(model.activeSpaceId).toBe(q.id)
    // listed after the normal Spaces (and Inbox), never inside ⌘1–9
    expect(model.spaces.map((s) => s.id)).toEqual([...before, q.id])
    expect(model.activateSpaceByIndex(3)).toBeNull() // only 3 normal Spaces
    expect(() => model.deleteSpace(q.id)).toThrow()
    expect(() => model.moveSpace(q.id, -1)).toThrow()
    expect(() => model.reorderSpaces([...before, q.id])).toThrow() // must be a permutation of the normal Spaces
  })

  it('toggling again returns to the previous Space and clears the tabs (closed, not on the reopen stack)', () => {
    const { model } = makeModel()
    const second = model.spaces[1]!.id
    model.activateSpace(second)
    const entered = model.toggleQuick()
    const q = entered.spaceId
    const a = model.createTab({ url: 'https://a.test/' })
    const b = model.createTab({ url: 'https://b.test/' })
    expect(model.getTab(a.id)!.spaceId).toBe(q)
    const closedBefore = model.closedTabCount
    const left = model.toggleQuick()
    expect(left).toMatchObject({ entered: false, spaceId: second })
    expect(left.clearedTabIds.sort()).toEqual([a.id, b.id].sort())
    expect(model.activeSpaceId).toBe(second)
    expect(model.tabs.filter((t) => t.spaceId === q)).toHaveLength(0)
    expect(model.closedTabCount).toBe(closedBefore)
    expect(model.drainChanges().delete.tabs).toEqual(expect.arrayContaining([a.id, b.id]))
    assertDense(model)
  })

  it('switching to any other Space leaves it and clears it', () => {
    const { model } = makeModel()
    model.toggleQuick()
    const t = model.createTab({ url: 'https://a.test/' })
    model.activateSpaceByIndex(2)
    expect(model.getTab(t.id)).toBeUndefined()
    // by tab, by next/prev, by Inbox
    model.toggleQuick()
    const u = model.createTab({ url: 'https://u.test/' })
    const other = model.createTab({ spaceId: model.spaces[0]!.id, url: 'https://o.test/', activate: false })
    model.activateTab(other.id)
    expect(model.getTab(u.id)).toBeUndefined()
    model.toggleQuick()
    const v = model.createTab({ url: 'https://v.test/' })
    model.nextSpace(-1)
    expect(model.getTab(v.id)).toBeUndefined()
    model.toggleQuick()
    const w = model.createTab({ url: 'https://w.test/' })
    model.activateSpace(model.ensureInbox().id)
    expect(model.getTab(w.id)).toBeUndefined()
  })

  it('moving a tab out of Quick Search keeps it', () => {
    const { model } = makeModel()
    model.toggleQuick()
    const t = model.createTab({ url: 'https://keep.test/' })
    model.moveToSpace(t.id, model.spaces[0]!.id)
    model.toggleQuick()
    expect(model.getTab(t.id)!.spaceId).toBe(model.spaces[0]!.id)
  })

  it('never starts a session inside Quick Search, and clearQuick empties it', () => {
    const { model } = makeModel()
    model.toggleQuick()
    model.createTab({ url: 'https://a.test/' })
    const spaces = [...model.spaces]
    const tabs = [...model.tabs]
    const quick = model.quickSpace()!
    const again = makeModel({ init: { spaces, tabs, activeSpaceId: quick.id } }).model
    expect(again.activeSpaceId).toBe(spaces[0]!.id)
    expect(again.clearQuick()).toHaveLength(1)
    expect(again.tabs.filter((t) => t.spaceId === quick.id)).toHaveLength(0)
  })

  it('the deleted-last-normal-Space guard ignores Inbox and Quick Search', () => {
    const { model } = makeModel({ seed: false })
    const only = model.createSpace({ name: 'Only', color: '#112233' })
    model.ensureInbox()
    model.ensureQuick()
    expect(() => model.deleteSpace(only.id)).toThrowError(expect.objectContaining({ code: 'last_space' }))
  })
})

describe('Space delete / restore', () => {
  it('restores tabs, order and activeness at the original position', () => {
    const { model } = makeModel()
    const [a, b, c] = model.spaces.map((s) => s.id) as [string, string, string]
    const t1 = model.createTab({ spaceId: b, url: 'https://1.test/', activate: false })
    const t2 = model.createTab({ spaceId: b, url: 'https://2.test/', activate: false })
    model.moveTab(t2.id, { index: 0 })
    model.activateTab(t1.id)
    const { backup, tabIds } = model.deleteSpace(b)
    expect(tabIds.sort()).toEqual([t1.id, t2.id].sort())
    expect(model.spaces.map((s) => s.id)).toEqual([a, c])
    model.restoreSpace(backup)
    expect(model.spaces.map((s) => s.id)).toEqual([a, b, c])
    expect(model.spaces.map((s) => s.order)).toEqual([0, 1, 2])
    expect(model.activeSpaceId).toBe(b)
    expect(model.activeTabId).toBe(t1.id)
    expect(model.visualOrder(b)).toEqual([t2.id, t1.id])
    assertDense(model)
    expect(() => model.restoreSpace(backup)).toThrow() // already back
  })

  it('delete + restore before a flush leaves nothing to delete, and a flushed delete re-inserts', () => {
    const { model } = makeModel()
    const b = model.spaces[1]!.id
    model.drainChanges()
    const { backup } = model.deleteSpace(b)
    model.restoreSpace(backup)
    const batch = model.drainChanges()
    expect(batch.delete.spaces).toEqual([])
    expect(batch.upsert.spaces.map((s) => s.id)).toContain(b)
  })
})
