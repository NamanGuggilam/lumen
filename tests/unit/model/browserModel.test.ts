import { describe, expect, it, vi } from 'vitest'
import { ModelError } from '../../../src/main/model'
import { assertDense, makeModel } from './helpers'

const sid = (m: ReturnType<typeof makeModel>['model'], i = 0) => m.spaces[i]!.id

describe('seed', () => {
  it('creates Physics/Apps/School and activates the first', () => {
    const { model } = makeModel()
    expect(model.spaces.map((s) => s.name)).toEqual(['Physics', 'Apps', 'School'])
    expect(model.spaces.map((s) => s.order)).toEqual([0, 1, 2])
    expect(model.activeSpaceId).toBe(model.spaces[0]!.id)
    for (const s of model.spaces) expect(s.partition).toBe(`persist:space-${s.id}`)
  })
  it('is a no-op when Spaces exist', () => {
    const { model } = makeModel()
    expect(model.seedIfEmpty()).toBe(false)
    expect(model.spaces).toHaveLength(3)
  })
})

describe('spaces', () => {
  it('create/update validate', () => {
    const { model } = makeModel()
    const s = model.createSpace({ name: ' Fun ', color: '#112233', icon: 'lucide:gamepad-2' })
    expect(s.name).toBe('Fun')
    expect(s.order).toBe(3)
    expect(model.updateSpace(s.id, { name: 'X', color: '#aabbcc', icon: null })).toMatchObject({ name: 'X', color: '#aabbcc' })
    expect(model.getSpace(s.id)!.icon).toBeUndefined()
    expect(() => model.createSpace({ name: '', color: '#112233' })).toThrow(ModelError)
    expect(() => model.createSpace({ name: 'a', color: 'red' })).toThrow(ModelError)
    expect(() => model.updateSpace('nope', {})).toThrowError(expect.objectContaining({ code: 'space_not_found' }))
  })
  it('createSpace on empty model activates it', () => {
    const { model } = makeModel({ init: {} })
    expect(model.activeSpaceId).toBeNull()
    const s = model.createSpace({ name: 'A', color: '#112233' })
    expect(model.activeSpaceId).toBe(s.id)
  })
  it('deleteSpace removes tabs, renumbers, activates neighbor', () => {
    const { model } = makeModel()
    const [a, b, c] = model.spaces.map((s) => s.id) as [string, string, string]
    model.activateSpace(b)
    const t1 = model.createTab({ url: 'https://1' })
    const t1c = model.createTab({ url: 'https://1c', parentId: t1.id, activate: false })
    const tc = model.createTab({ spaceId: c, url: 'https://c', activate: false })
    model.drainChanges()
    const res = model.deleteSpace(b)
    expect(res.tabIds.sort()).toEqual([t1.id, t1c.id].sort())
    expect(model.activeSpaceId).toBe(c)
    expect(model.getTab(t1.id)).toBeUndefined()
    expect(model.getTab(t1c.id)).toBeUndefined()
    expect(model.getTab(tc.id)).toBeDefined()
    expect(model.spaces.map((s) => [s.id, s.order])).toEqual([[a, 0], [c, 1]])
    const ch = model.drainChanges()
    expect(ch.delete.spaces).toEqual([b])
    expect(ch.delete.tabs.sort()).toEqual([t1.id, t1c.id].sort())
    expect(() => model.deleteSpace(b)).toThrow(ModelError)
  })
  it('deleting the last position activates the previous Space', () => {
    const { model } = makeModel()
    const c = sid(model, 2)
    model.activateSpace(c)
    model.deleteSpace(c)
    expect(model.activeSpaceId).toBe(sid(model, 1))
  })
  it('cannot delete the last Space', () => {
    const { model } = makeModel()
    model.deleteSpace(sid(model, 2))
    model.deleteSpace(sid(model, 1))
    expect(() => model.deleteSpace(sid(model, 0))).toThrowError(expect.objectContaining({ code: 'last_space' }))
  })
  it('reorderSpaces requires a permutation', () => {
    const { model } = makeModel()
    const [a, b, c] = model.spaces.map((s) => s.id) as [string, string, string]
    model.reorderSpaces([c, a, b])
    expect(model.spaces.map((s) => s.id)).toEqual([c, a, b])
    expect(() => model.reorderSpaces([a, b])).toThrow(ModelError)
    expect(() => model.reorderSpaces([a, a, b])).toThrow(ModelError)
    expect(() => model.reorderSpaces([a, b, 'x'])).toThrow(ModelError)
  })
  it('activateSpaceByIndex', () => {
    const { model } = makeModel()
    expect(model.activateSpaceByIndex(2)).toBe(sid(model, 2))
    expect(model.activeSpaceId).toBe(sid(model, 2))
    expect(model.activateSpaceByIndex(8)).toBeNull()
    expect(model.activateSpaceByIndex(-1)).toBeNull()
    expect(model.activeSpaceId).toBe(sid(model, 2))
  })
  it('activateSpace stamps losing and gaining tabs and falls back to first tab', () => {
    const { model, clock } = makeModel()
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ spaceId: sid(model, 1), url: 'https://b', activate: false })
    clock.t += 5000
    model.activateSpace(sid(model, 1))
    expect(model.getTab(a.id)!.lastFocusedAt).toBe(clock.t)
    expect(model.getTab(b.id)!.lastFocusedAt).toBe(clock.t)
    expect(model.activeTabId).toBe(b.id)
    expect(() => model.activateSpace('zz')).toThrow(ModelError)
  })
})

describe('tabs', () => {
  it('createTab on top / bottom per setting', () => {
    for (const pos of ['top', 'bottom'] as const) {
      const { model } = makeModel({ settings: { tabs: { newTabPosition: pos } } })
      const a = model.createTab({ url: 'https://a' })
      const b = model.createTab({ url: 'https://b' })
      const c = model.createTab({ url: 'https://c' })
      const ids = model.visualOrder(model.activeSpaceId!)
      expect(ids).toEqual(pos === 'top' ? [c.id, b.id, a.id] : [a.id, b.id, c.id])
      assertDense(model)
    }
  })
  it('createTab as a child goes first among siblings; validation', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const t = model.createTab({ url: 'https://a' })
    const c1 = model.createTab({ url: 'https://b', parentId: t.id, activate: false })
    const c2 = model.createTab({ url: 'https://c', parentId: t.id, activate: false })
    expect(model.childrenOf(t.id)).toEqual([c2.id, c1.id])
    expect(model.getTab(c2.id)).toMatchObject({ parentId: t.id, order: 0 })
    expect(model.activeTabId).toBe(t.id)
    expect(() => model.createTab({ spaceId: sid(model, 1), url: 'x', parentId: t.id })).toThrow(ModelError)
    expect(() => model.createTab({ url: 'x', parentId: 'bad' })).toThrowError(expect.objectContaining({ code: 'tab_not_found' }))
    expect(() => model.createTab({ url: 'x', parentId: c1.id })).toThrow(ModelError) // depth
    model.pinTab(t.id)
    expect(() => model.createTab({ url: 'x', parentId: t.id })).not.toThrow() // a locked parent is fine
    expect(() => model.createTab({ spaceId: 'bad', url: 'x' })).toThrow(ModelError)
    const { model: empty } = makeModel({ init: {} })
    expect(() => empty.createTab({ url: 'x' })).toThrowError(expect.objectContaining({ code: 'no_spaces' }))
    assertDense(model)
  })
  it('activateTab switches Space and stamps both tabs', () => {
    const { model, clock } = makeModel()
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ spaceId: sid(model, 1), url: 'https://b', activate: false })
    clock.t += 1000
    model.activateTab(b.id)
    expect(model.activeSpaceId).toBe(sid(model, 1))
    expect(model.getTab(a.id)!.lastFocusedAt).toBe(clock.t)
    expect(model.getTab(b.id)!.lastFocusedAt).toBe(clock.t)
    expect(() => model.activateTab('zz')).toThrowError(expect.objectContaining({ code: 'tab_not_found' }))
  })
  it('closeTab picks next below, else above, else null', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const [a, b, c] = ['a', 'b', 'c'].map((x) => model.createTab({ url: `https://${x}` }))
    model.activateTab(b!.id)
    expect(model.closeTab(b!.id)).toBe(c!.id)
    expect(model.activeTabId).toBe(c!.id)
    expect(model.closeTab(c!.id)).toBe(a!.id)
    expect(model.closeTab(a!.id)).toBeNull()
    expect(model.activeTabId).toBeNull()
    assertDense(model)
  })
  it('closeTab of non-active tab leaves active alone', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    expect(model.closeTab(a.id)).toBe(b.id)
    expect(model.activeTabId).toBe(b.id)
    expect(() => model.closeTab('zz')).toThrow(ModelError)
  })
  it('reopen restores most recent first, with position, activation and 25 cap', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const tabs = [0, 1, 2].map((i) => model.createTab({ url: `https://${i}` }))
    model.closeTab(tabs[1]!.id)
    model.closeTab(tabs[2]!.id)
    const r = model.reopenClosedTab()!
    expect(r.id).toBe(tabs[2]!.id)
    expect(model.activeTabId).toBe(r.id)
    const r2 = model.reopenClosedTab()!
    expect(r2.id).toBe(tabs[1]!.id)
    expect(model.visualOrder(model.activeSpaceId!)).toEqual([tabs[0]!.id, tabs[1]!.id, tabs[2]!.id])
    expect(model.reopenClosedTab()).toBeNull()
    assertDense(model)

    for (let i = 0; i < 30; i++) {
      const t = model.createTab({ url: `https://n${i}` })
      model.closeTab(t.id)
    }
    expect(model.closedTabCount).toBe(25)
  })
  it('updateTabMeta patches, only marks real changes', () => {
    const { model } = makeModel()
    const t = model.createTab({ url: 'https://a' })
    model.drainChanges()
    model.updateTabMeta(t.id, { title: t.title })
    expect(model.hasPendingChanges()).toBe(false)
    model.updateTabMeta(t.id, {
      url: 'https://b',
      title: 'B',
      faviconUrl: 'f',
      zoom: 1.5,
      navHistory: { entries: [{ url: 'https://b', title: 'B' }], index: 0 },
    })
    expect(model.getTab(t.id)).toMatchObject({ url: 'https://b', title: 'B', faviconUrl: 'f', zoom: 1.5 })
    expect(model.drainChanges().upsert.tabs).toHaveLength(1)
    expect(() => model.updateTabMeta('zz', {})).toThrow(ModelError)
  })
})

describe('change tracking', () => {
  it('drain returns and clears; delete supersedes upsert and vice versa', () => {
    const { model } = makeModel()
    model.drainChanges()
    const t = model.createTab({ url: 'https://a' })
    let ch = model.drainChanges()
    expect(ch.upsert.tabs.map((x) => x.id)).toContain(t.id)
    expect(model.hasPendingChanges()).toBe(false)
    expect(model.drainChanges()).toEqual({ upsert: { spaces: [], folders: [], tabs: [] }, delete: { spaces: [], folders: [], tabs: [] } })

    model.closeTab(t.id)
    ch = model.drainChanges()
    expect(ch.delete.tabs).toEqual([t.id])
    expect(ch.upsert.tabs.map((x) => x.id)).not.toContain(t.id)

    model.reopenClosedTab()
    ch = model.drainChanges()
    expect(ch.delete.tabs).toEqual([])
    expect(ch.upsert.tabs.map((x) => x.id)).toContain(t.id)
  })
  it('create-then-delete within a batch yields only a delete', () => {
    const { model } = makeModel()
    model.drainChanges()
    const t = model.createTab({ url: 'https://a' })
    model.closeTab(t.id)
    const ch = model.drainChanges()
    expect(ch.upsert.tabs).toEqual([])
    expect(ch.delete.tabs).toEqual([t.id])
  })
  it('drained upserts are copies', () => {
    const { model } = makeModel()
    const ch = model.drainChanges()
    ch.upsert.spaces[0]!.name = 'hacked'
    expect(model.spaces[0]!.name).toBe('Physics')
  })
  it('seeding records spaces; onChange fires and unsubscribes', () => {
    const { model } = makeModel({ seed: false })
    const fn = vi.fn()
    const off = model.onChange(fn)
    model.seedIfEmpty()
    expect(fn).toHaveBeenCalledTimes(1)
    expect(model.drainChanges().upsert.spaces).toHaveLength(3)
    off()
    model.createTab({ url: 'https://a' })
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('construction from storage', () => {
  it('drops invalid active pointers', () => {
    const { model: m1 } = makeModel()
    const t = m1.createTab({ url: 'https://a' })
    const init = {
      spaces: [...m1.spaces],
      tabs: [...m1.tabs],
      activeSpaceId: 'gone',
      activeTabBySpace: { [m1.spaces[0]!.id]: t.id, [m1.spaces[1]!.id]: t.id, zz: 'q' },
    }
    const { model } = makeModel({ init })
    expect(model.activeSpaceId).toBe(m1.spaces[0]!.id)
    expect(model.activeTabBySpace).toEqual({ [m1.spaces[0]!.id]: t.id })
    expect(model.drainChanges().upsert.tabs).toEqual([]) // loading is not a change
  })
})
