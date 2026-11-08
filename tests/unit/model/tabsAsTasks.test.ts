import { describe, expect, it } from 'vitest'
import { ModelError, isAwayFromHome } from '../../../src/main/model'
import { assertDense, makeModel, prng } from './helpers'

const sid = (m: ReturnType<typeof makeModel>['model'], i = 0) => m.spaces[i]!.id
const bottom = { tabs: { newTabPosition: 'bottom' as const } }
const mk = (m: ReturnType<typeof makeModel>['model'], names: string[]) =>
  names.map((x) => m.createTab({ url: `https://${x}` })) as any[]

describe('pinning, locking and moving', () => {
  it('lock sets pinnedUrl; unlock clears it and goes to top of the top level', () => {
    const { model } = makeModel({ settings: bottom })
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    expect(model.isLocked(a.id)).toBe(false)
    model.lockTab(b.id)
    expect(model.isLocked(b.id)).toBe(true)
    expect(model.getTab(b.id)).toMatchObject({ pinned: true, pinnedUrl: 'https://b', parentId: null })
    model.pinTab(a.id)
    expect(model.getTab(a.id)!.order).toBe(1)
    model.unlockTab(b.id)
    expect(model.getTab(b.id)).toMatchObject({ pinned: false, parentId: null, order: 0 })
    expect(model.getTab(b.id)!.pinnedUrl).toBeUndefined()
    assertDense(model)
  })
  it('locking a child clears its parent; locking a parent keeps its children', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b, c, d, e] = mk(model, ['a', 'b', 'c', 'd', 'e'])
    model.indent(c.id) // c under b
    model.indent(d.id) // previous top-level of d is b
    expect(model.childrenOf(b.id)).toEqual([c.id, d.id])
    model.lockTab(c.id)
    expect(model.getTab(c.id)).toMatchObject({ pinned: true, parentId: null })
    expect(model.childrenOf(b.id)).toEqual([d.id])
    model.lockTab(b.id)
    expect(model.getTab(d.id)).toMatchObject({ parentId: b.id, pinned: false })
    expect(model.visualOrder(s)).toEqual([c.id, b.id, d.id, a.id, e.id])
    model.unlockTab(b.id)
    expect(model.childrenOf(b.id)).toEqual([d.id])
    assertDense(model)
  })
  it('locked tabs can be parents (subpages stay unlocked) but never subpages', () => {
    const { model } = makeModel({ settings: bottom })
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    model.lockTab(a.id)
    expect(() => model.indent(a.id)).toThrowError(expect.objectContaining({ code: 'locked' }))
    model.moveTab(b.id, { parentId: a.id, index: 0 })
    expect(model.getTab(b.id)).toMatchObject({ parentId: a.id, pinned: false })
    const c = model.createTab({ url: 'https://c', parentId: a.id })
    expect(model.childrenOf(a.id)).toEqual([c.id, b.id])
    expect(() => model.moveTab(a.id, { parentId: b.id, index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab(c.id, { pinned: true, parentId: a.id, index: 0 })).toThrow(ModelError)
    // Leaving the Space hands the subpages to the top level of the old Space.
    model.moveToSpace(a.id, model.spaces[1]!.id)
    expect(model.getTab(b.id)!.parentId).toBeNull()
    assertDense(model)
  })
  it('pinned tab keeps pinnedUrl when moved within the grid', () => {
    const { model } = makeModel()
    const a = model.createTab({ url: 'https://a' })
    model.pinTab(a.id)
    model.updateTabMeta(a.id, { url: 'https://elsewhere' })
    const b = model.createTab({ url: 'https://b' })
    model.pinTab(b.id)
    model.moveTab(a.id, { index: 1 })
    expect(model.getTab(a.id)).toMatchObject({ pinnedUrl: 'https://a', order: 1 })
  })
  it('returnHome / isAwayFromHome', () => {
    const { model } = makeModel()
    const a = model.createTab({ url: 'https://a.com/x/' })
    expect(() => model.returnHome(a.id)).toThrow(ModelError)
    model.pinTab(a.id)
    expect(model.isAwayFromHome(model.getTab(a.id)!)).toBe(false)
    model.updateTabMeta(a.id, { url: 'https://a.com/x?q=1#h' })
    expect(model.isAwayFromHome(model.getTab(a.id)!)).toBe(false)
    model.updateTabMeta(a.id, { url: 'https://a.com/y' })
    expect(model.isAwayFromHome(model.getTab(a.id)!)).toBe(true)
    expect(model.returnHome(a.id)).toBe('https://a.com/x/')
    expect(model.getTab(a.id)!.url).toBe('https://a.com/x/')
    expect(isAwayFromHome({ pinned: true, pinnedUrl: 'https://a.com', url: 'https://b.com' })).toBe(true)
    expect(isAwayFromHome({ pinned: false, url: 'https://b.com' })).toBe(false)
    expect(isAwayFromHome({ pinned: true, pinnedUrl: 'https://a.com', url: 'https://a.com/' })).toBe(false)
  })
  it('moveTab between parents, top level and Spaces keeps every container dense', () => {
    const { model } = makeModel({ settings: bottom })
    const s0 = sid(model, 0)
    const s1 = sid(model, 1)
    const [a, b, c, d] = mk(model, ['a', 'b', 'c', 'd'])
    model.moveTab(b.id, { parentId: a.id, index: 0 })
    model.moveTab(c.id, { parentId: a.id, index: 1 })
    expect(model.childrenOf(a.id)).toEqual([b.id, c.id])
    model.moveTab(d.id, { parentId: a.id, index: 1 })
    expect(model.childrenOf(a.id)).toEqual([b.id, d.id, c.id])
    model.moveTab(c.id, { parentId: null, index: 0 })
    expect(model.visualOrder(s0)).toEqual([c.id, a.id, b.id, d.id])
    // moving with no parentId keeps the parent
    model.moveTab(d.id, { index: 0 })
    expect(model.childrenOf(a.id)).toEqual([d.id, b.id])
    // active tab moved to another Space: old Space falls back to a neighbour
    model.activateTab(d.id)
    model.moveTab(d.id, { spaceId: s1, index: 0 })
    expect(model.getTab(d.id)).toMatchObject({ spaceId: s1, parentId: null })
    expect(model.activeTabBySpace[s0]).not.toBe(d.id)
    expect(() => model.moveTab(d.id, { spaceId: s1, parentId: a.id, index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab(d.id, { parentId: d.id, index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab(d.id, { spaceId: 'x', index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab('x', { index: 0 })).toThrow(ModelError)
    assertDense(model)
  })
  it('moving a parent to another Space promotes its children in the old Space', () => {
    const { model } = makeModel({ settings: bottom })
    const s0 = sid(model, 0)
    const s1 = sid(model, 1)
    const [a, b, c] = mk(model, ['a', 'b', 'c'])
    model.indent(b.id)
    model.moveToSpace(a.id, s1)
    expect(model.visualOrder(s0)).toEqual([b.id, c.id])
    expect(model.getTab(b.id)!.parentId).toBeNull()
    expect(model.visualOrder(s1)).toEqual([a.id])
    assertDense(model)
  })
  it('a tab with subpages cannot become a subpage', () => {
    const { model } = makeModel({ settings: bottom })
    const [a, b, c] = mk(model, ['a', 'b', 'c'])
    model.indent(b.id) // b under a
    expect(() => model.moveTab(a.id, { parentId: c.id, index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab(c.id, { parentId: b.id, index: 0 })).toThrow(ModelError) // depth 3
    expect(() => model.indent(a.id)).toThrow(ModelError) // nothing above
  })
  it('index is clamped', () => {
    const { model } = makeModel({ settings: bottom })
    const a = model.createTab({ url: 'https://a' })
    model.createTab({ url: 'https://b' })
    model.moveTab(a.id, { index: 99 })
    expect(model.getTab(a.id)!.order).toBe(1)
    model.moveTab(a.id, { index: -5 })
    expect(model.getTab(a.id)!.order).toBe(0)
  })

  it('random operation sequences keep every invariant (property)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = prng(seed)
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!
      const { model } = makeModel({ settings: { tabs: { newTabPosition: rnd() < 0.5 ? 'top' : 'bottom' } } })
      model.ensureInbox()
      for (let step = 0; step < 200; step++) {
        const spaces = model.spaces.map((s) => s.id)
        const tabs = model.tabs.map((t) => t.id)
        const r = rnd()
        try {
          if (r < 0.15 || tabs.length < 3) model.createTab({ spaceId: pick(spaces), url: `https://${step}`, activate: rnd() < 0.5 })
          else if (r < 0.22) model.createTab({ url: `https://c${step}`, parentId: pick(tabs), activate: rnd() < 0.5 })
          else if (r < 0.28) model.closeTab(pick(tabs))
          else if (r < 0.32) model.reopenClosedTab()
          else if (r < 0.37) model.lockTab(pick(tabs))
          else if (r < 0.41) model.unlockTab(pick(tabs))
          else if (r < 0.5) model.indent(pick(tabs))
          else if (r < 0.58) model.outdent(pick(tabs))
          else if (r < 0.61) model.setCollapsed(pick(tabs), rnd() < 0.5)
          else if (r < 0.64) model.moveToSpace(pick(tabs), pick(spaces))
          else if (r < 0.66) model.removeTabs([pick(tabs)])
          else {
            const spaceId = rnd() < 0.7 ? undefined : pick(spaces)
            const opts: Parameters<typeof model.moveTab>[1] = { index: Math.floor(rnd() * 8) - 1 }
            if (spaceId) opts.spaceId = spaceId
            const k = rnd()
            if (k < 0.2) opts.pinned = true
            else if (k < 0.4) opts.pinned = false
            if (k > 0.5 && k < 0.7) opts.parentId = null
            else if (k >= 0.7) opts.parentId = pick(tabs)
            model.moveTab(pick(tabs), opts)
          }
        } catch (e) {
          if (!(e instanceof ModelError)) throw e // invalid combos are allowed to be rejected
        }
        assertDense(model)
        for (const [s, t] of Object.entries(model.activeTabBySpace)) expect(model.getTab(t)?.spaceId).toBe(s)
      }
    }
  })
})

describe('subpages', () => {
  it('indent makes the tab the last child of the previous top-level tab', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b, c, d] = mk(model, ['a', 'b', 'c', 'd'])
    model.indent(b.id)
    model.indent(c.id) // previous top-level of c is now a
    expect(model.childrenOf(a.id)).toEqual([b.id, c.id])
    expect(model.visualOrder(s)).toEqual([a.id, b.id, c.id, d.id])
    expect(model.getTab(d.id)!.order).toBe(1)
    expect(() => model.indent(b.id)).toThrow(ModelError) // already a child
    expect(() => model.indent(a.id)).toThrow(ModelError) // first
    expect(() => model.indent('nope')).toThrowError(expect.objectContaining({ code: 'tab_not_found' }))
    assertDense(model)
  })
  it('indent skips locked tabs and refuses to nest a parent', () => {
    const { model } = makeModel({ settings: bottom })
    const [a, b, c] = mk(model, ['a', 'b', 'c'])
    model.indent(b.id)
    model.indent(c.id)
    // c and b under a; a has children so it can't be indented, and a is first anyway
    expect(() => model.indent(a.id)).toThrow(ModelError)
    model.lockTab(a.id) // children stay under the locked parent
    expect(model.getTab(b.id)!.parentId).toBe(a.id)
    model.outdent(b.id)
    expect(() => model.indent(b.id)).toThrow(ModelError) // first in the top level (locked a is in the grid)
    model.outdent(c.id)
    model.indent(c.id)
    expect(model.getTab(c.id)!.parentId).toBe(b.id)
    expect(() => model.indent(b.id)).toThrow(ModelError) // b has a child now
  })
  it('outdent puts the child right after its old parent', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b, c, d] = mk(model, ['a', 'b', 'c', 'd'])
    model.indent(b.id)
    model.indent(c.id)
    model.outdent(b.id)
    expect(model.visualOrder(s)).toEqual([a.id, c.id, b.id, d.id])
    expect(model.getTab(b.id)!.parentId).toBeNull()
    expect(model.childrenOf(a.id)).toEqual([c.id])
    expect(() => model.outdent(b.id)).toThrow(ModelError)
    expect(model.getTab(a.id)!.order).toBe(0)
    expect(model.getTab(b.id)!.order).toBe(1)
    assertDense(model)
  })
  it('collapse hides children in visualOrder; only real changes are recorded', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b] = mk(model, ['a', 'b'])
    model.indent(b.id)
    model.drainChanges()
    model.setCollapsed(a.id, true)
    expect(model.getTab(a.id)!.collapsed).toBe(true)
    expect(model.visualOrder(s)).toEqual([a.id])
    expect(model.drainChanges().upsert.tabs.map((t) => t.id)).toEqual([a.id])
    model.setCollapsed(a.id, true)
    expect(model.hasPendingChanges()).toBe(false)
    model.setCollapsed(a.id, false)
    expect(model.getTab(a.id)!.collapsed).toBeUndefined()
    expect(model.visualOrder(s)).toEqual([a.id, b.id])
    expect(() => model.setCollapsed('x', true)).toThrow(ModelError)
  })
  it('archiving (removeTabs) a parent promotes children', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b, c] = mk(model, ['a', 'b', 'c'])
    model.indent(b.id)
    model.removeTabs([a.id])
    expect(model.visualOrder(s)).toEqual([b.id, c.id])
    assertDense(model)
  })
  it('closeTab neighbor crosses locked/child boundaries and skips collapsed children', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const p = model.createTab({ url: 'https://p' })
    model.pinTab(p.id)
    const [x, y, z] = mk(model, ['x', 'y', 'z'])
    model.indent(y.id) // y under x
    expect(model.visualOrder(s)).toEqual([p.id, x.id, y.id, z.id])
    model.setCollapsed(x.id, true)
    expect(model.visualOrder(s)).toEqual([p.id, x.id, z.id])
    expect(model.visualOrder(s, { includeCollapsed: true })).toEqual([p.id, x.id, y.id, z.id])
    model.activateTab(z.id)
    expect(model.closeTab(z.id)).toBe(x.id) // above, skipping hidden y
  })
  it('closing the active tab goes back to the tab you were on before it, not the one above', () => {
    const { model } = makeModel({ settings: bottom })
    const [a, b, c] = mk(model, ['a', 'b', 'c'])
    model.activateTab(a.id)
    const n = model.createTab({ url: 'https://new' }) // opens at the bottom, below c
    expect(model.activeTabId).toBe(n.id)
    expect(model.closeTab(n.id)).toBe(a.id) // last open tab, not c (the one above)
    model.activateTab(b.id)
    model.activateTab(c.id)
    expect(model.closeTab(c.id)).toBe(b.id)
    expect(model.closeTab(b.id)).toBe(a.id)
  })
  it('closing with no earlier tab to go back to falls back to the tab below, else above', () => {
    const { model } = makeModel({ settings: bottom })
    const [x, y] = mk(model, ['x', 'y'])
    model.closeTab(x.id)
    model.activateTab(y.id)
    const z = model.createTab({ url: 'https://z' })
    model.closeTab(y.id) // not active: z stays
    expect(model.activeTabId).toBe(z.id)
    const w = model.createTab({ url: 'https://w', activate: false })
    expect(model.closeTab(z.id)).toBe(w.id)
  })
  it('closeTab on a locked tab throws locked and changes nothing', () => {
    const { model } = makeModel()
    const a = model.createTab({ url: 'https://a' })
    model.lockTab(a.id)
    model.drainChanges()
    expect(() => model.closeTab(a.id)).toThrowError(expect.objectContaining({ code: 'locked' }))
    expect(model.getTab(a.id)).toBeDefined()
    expect(model.closedTabCount).toBe(0)
    expect(model.hasPendingChanges()).toBe(false)
  })
  it('closing a parent promotes its children in its place; reopening restores its slot', () => {
    const { model } = makeModel({ settings: bottom })
    const s = model.activeSpaceId!
    const [a, b, c, d] = mk(model, ['a', 'b', 'c', 'd'])
    model.indent(c.id) // c is below b: its previous top-level tab is b
    const e = model.createTab({ url: 'https://e', parentId: b.id, activate: false }) // e first, then c
    expect(model.childrenOf(b.id)).toEqual([e.id, c.id])
    model.closeTab(b.id)
    expect(model.visualOrder(s)).toEqual([a.id, e.id, c.id, d.id])
    expect(model.getTab(e.id)!.parentId).toBeNull()
    assertDense(model)
    expect(model.reopenClosedTab()!.id).toBe(b.id)
    expect(model.visualOrder(s)).toEqual([a.id, b.id, e.id, c.id, d.id])
    assertDense(model)
  })
  it('reopen restores parentId while the parent exists, else top level', () => {
    const { model } = makeModel()
    const p = model.createTab({ url: 'https://p' })
    const c = model.createTab({ url: 'https://c', parentId: p.id })
    model.closeTab(c.id)
    expect(model.reopenClosedTab()!.parentId).toBe(p.id)
    expect(model.childrenOf(p.id)).toEqual([c.id])
    model.closeTab(c.id)
    const { model: m2 } = makeModel({ init: { spaces: [...model.spaces], tabs: [], closedStack: model.closedStack } })
    const r = m2.reopenClosedTab()!
    expect(r.id).toBe(c.id)
    expect(r.parentId).toBeNull() // p isn't in m2
    assertDense(m2)
    // closed tab from a deleted Space is dropped
    model.activateSpace(sid(model, 1))
    const u = model.createTab({ url: 'https://b' })
    model.closeTab(u.id)
    model.reopenClosedTab() // u
    model.closeTab(u.id)
    model.deleteSpace(sid(model, 1))
    expect(model.closedStack.some((t) => t.id === u.id)).toBe(false)
  })
  it('closed stack round-trips through the constructor, capped at 25', () => {
    const { model } = makeModel({ settings: bottom })
    for (let i = 0; i < 30; i++) model.closeTab(model.createTab({ url: `https://n${i}` }).id)
    const stack = model.closedStack
    expect(stack).toHaveLength(25)
    expect(stack[24]!.url).toBe('https://n29')
    const { model: m2 } = makeModel({ init: { spaces: [...model.spaces], tabs: [], closedStack: [...stack, ...stack] } })
    expect(m2.closedTabCount).toBe(25)
    expect(m2.reopenClosedTab()!.url).toBe('https://n29')
    model.closedStack[0]!.url = 'mutated'
    expect(model.closedStack[0]!.url).not.toBe('mutated')
  })
})

describe('rename', () => {
  it('trims, clears on empty/null, marks only real changes', () => {
    const { model } = makeModel()
    const t = model.createTab({ url: 'https://a' })
    model.drainChanges()
    expect(model.renameTab(t.id, '  My task ').customTitle).toBe('My task')
    expect(model.drainChanges().upsert.tabs).toHaveLength(1)
    model.renameTab(t.id, 'My task')
    expect(model.hasPendingChanges()).toBe(false)
    expect(model.renameTab(t.id, '   ').customTitle).toBeUndefined()
    expect(model.drainChanges().upsert.tabs).toHaveLength(1)
    model.renameTab(t.id, 'x')
    expect(model.renameTab(t.id, null).customTitle).toBeUndefined()
    expect('customTitle' in model.getTab(t.id)!).toBe(false)
    expect(() => model.renameTab('zz', 'x')).toThrowError(expect.objectContaining({ code: 'tab_not_found' }))
  })
})

describe('spaces: private, inbox, navigation', () => {
  it('private Spaces get a non-persistent partition', () => {
    const { model } = makeModel()
    const s = model.createSpace({ name: 'Secret', color: '#112233', private: true })
    expect(s.private).toBe(true)
    expect(s.partition).toBe(`space-private-${s.id}`)
    expect(s.partition.startsWith('persist:')).toBe(false)
    const n = model.createSpace({ name: 'Normal', color: '#112233' })
    expect(n.private).toBeUndefined()
    expect(n.partition).toBe(`persist:space-${n.id}`)
  })
  it('ensureInbox is idempotent, sorted last, and never activated implicitly', () => {
    const { model } = makeModel()
    const active = model.activeSpaceId
    const inbox = model.ensureInbox()
    expect(inbox).toMatchObject({ kind: 'inbox', name: 'Inbox', partition: 'persist:space-inbox' })
    expect(model.ensureInbox().id).toBe(inbox.id)
    expect(model.spaces.filter((s) => s.kind === 'inbox')).toHaveLength(1)
    expect(model.spaces.map((s) => s.name)).toEqual(['Physics', 'Apps', 'School', 'Inbox'])
    expect(model.activeSpaceId).toBe(active)
    model.createSpace({ name: 'Later', color: '#112233' })
    expect(model.spaces.at(-1)!.id).toBe(inbox.id)
    expect(model.spaces.filter((s) => s.kind !== 'inbox').map((s) => s.order)).toEqual([0, 1, 2, 3])
  })
  it('inbox is excluded from index activation, reorder, seeding; cannot be deleted or moved', () => {
    const { model } = makeModel({ seed: false })
    const inbox = model.ensureInbox()
    expect(model.seedIfEmpty()).toBe(true) // the Inbox doesn't count
    expect(model.spaces.filter((s) => s.kind !== 'inbox')).toHaveLength(3)
    expect(model.activeSpaceId).toBe(model.spaces[0]!.id)
    expect(model.activateSpaceByIndex(3)).toBeNull()
    const [a, b, c] = model.spaces.slice(0, 3).map((s) => s.id) as [string, string, string]
    expect(() => model.reorderSpaces([a, b, c, inbox.id])).toThrow(ModelError)
    expect(() => model.reorderSpaces([a, b])).toThrow(ModelError)
    model.reorderSpaces([c, b, a])
    expect(model.spaces.map((s) => s.id)).toEqual([c, b, a, inbox.id])
    expect(() => model.deleteSpace(inbox.id)).toThrowError(expect.objectContaining({ code: 'invalid_argument' }))
    expect(() => model.moveSpace(inbox.id, 1)).toThrow(ModelError)
    // the Inbox doesn't count as a spare Space
    model.deleteSpace(b)
    model.deleteSpace(a)
    expect(() => model.deleteSpace(c)).toThrowError(expect.objectContaining({ code: 'last_space' }))
    model.activateSpace(inbox.id)
    const t = model.createTab({ url: 'https://shared' })
    expect(t.spaceId).toBe(inbox.id)
  })
  it('nextSpace walks normal Spaces without wrapping; moveSpace swaps', () => {
    const { model } = makeModel()
    model.ensureInbox()
    const [a, b, c] = model.spaces.slice(0, 3).map((s) => s.id) as [string, string, string]
    expect(model.nextSpace(-1)).toBeNull()
    expect(model.nextSpace(1)).toBe(b)
    expect(model.nextSpace(1)).toBe(c)
    expect(model.nextSpace(1)).toBeNull()
    expect(model.activeSpaceId).toBe(c)
    expect(model.nextSpace(-1)).toBe(b)
    model.moveSpace(b, -1)
    expect(model.spaces.slice(0, 3).map((s) => s.id)).toEqual([b, a, c])
    expect(model.spaces.slice(0, 3).map((s) => s.order)).toEqual([0, 1, 2])
    model.moveSpace(b, -1) // already first: no-op
    model.moveSpace(c, 1) // already last: no-op
    expect(model.spaces.slice(0, 3).map((s) => s.id)).toEqual([b, a, c])
    expect(() => model.moveSpace('x', 1)).toThrow(ModelError)
    // from the Inbox, previous goes to the last normal Space
    model.activateSpace(model.spaces[3]!.id)
    expect(model.nextSpace(1)).toBeNull()
    expect(model.nextSpace(-1)).toBe(c)
  })
  it('moveToSpace: top of target for unlocked, end of the locked grid for locked', () => {
    const { model } = makeModel({ settings: bottom })
    const s0 = sid(model, 0)
    const s1 = sid(model, 1)
    const x = model.createTab({ spaceId: s1, url: 'https://x', activate: false })
    const l = model.createTab({ spaceId: s1, url: 'https://l', activate: false })
    model.lockTab(l.id)
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    const p = model.createTab({ url: 'https://p' })
    model.lockTab(p.id)
    model.moveToSpace(a.id, s1)
    expect(model.visualOrder(s1)).toEqual([l.id, a.id, x.id])
    model.moveToSpace(p.id, s1)
    expect(model.getTab(p.id)).toMatchObject({ spaceId: s1, pinned: true, order: 1, pinnedUrl: 'https://p' })
    model.moveToSpace(b.id, s0) // same Space: stays on top
    expect(model.visualOrder(s0)).toEqual([b.id])
    expect(() => model.moveToSpace(b.id, 'zz')).toThrow(ModelError)
    expect(() => model.moveToSpace('zz', s0)).toThrow(ModelError)
    assertDense(model)
  })
})
