import { describe, expect, it, vi } from 'vitest'
import { ModelError, isAwayFromHome } from '../../../src/main/model'
import { assertDense, makeModel, prng } from './helpers'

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
    const s = model.createSpace({ name: ' Fun ', color: '#112233', icon: '🎮' })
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
  it('deleteSpace removes tabs and folders, renumbers, activates neighbor', () => {
    const { model } = makeModel()
    const [a, b, c] = model.spaces.map((s) => s.id) as [string, string, string]
    model.activateSpace(b)
    const t1 = model.createTab({ url: 'https://1' })
    const f = model.createFolder({ spaceId: b, tabIds: [t1.id] })
    const tc = model.createTab({ spaceId: c, url: 'https://c', activate: false })
    model.drainChanges()
    const res = model.deleteSpace(b)
    expect(res.tabIds).toEqual([t1.id])
    expect(model.activeSpaceId).toBe(c)
    expect(model.getTab(t1.id)).toBeUndefined()
    expect(model.getFolder(f.id)).toBeUndefined()
    expect(model.getTab(tc.id)).toBeDefined()
    expect(model.spaces.map((s) => [s.id, s.order])).toEqual([[a, 0], [c, 1]])
    const ch = model.drainChanges()
    expect(ch.delete).toMatchObject({ spaces: [b], folders: [f.id], tabs: [t1.id] })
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
  it('createTab in folder, other Space, validation, activate=false', () => {
    const { model } = makeModel()
    const s0 = sid(model, 0)
    const t = model.createTab({ url: 'https://a' })
    const f = model.createFolder({ spaceId: s0, tabIds: [t.id] })
    const inF = model.createTab({ url: 'https://b', folderId: f.id, activate: false })
    expect(inF.folderId).toBe(f.id)
    expect(model.activeTabId).toBe(t.id)
    expect(() => model.createTab({ spaceId: sid(model, 1), url: 'x', folderId: f.id })).toThrow(ModelError)
    expect(() => model.createTab({ spaceId: 'bad', url: 'x' })).toThrow(ModelError)
    expect(() => model.createTab({ url: 'x', folderId: 'bad' })).toThrow(ModelError)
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
  it('closeTab neighbor crosses pinned/folder boundaries and skips collapsed folders', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s = model.activeSpaceId!
    const p = model.createTab({ url: 'https://p' })
    model.pinTab(p.id)
    const x = model.createTab({ url: 'https://x' })
    const y = model.createTab({ url: 'https://y' })
    const z = model.createTab({ url: 'https://z' })
    const f = model.createFolder({ spaceId: s, tabIds: [y.id] })
    // visual: p, x, [f: y], z
    expect(model.visualOrder(s)).toEqual([p.id, x.id, y.id, z.id])
    model.toggleFolder(f.id, true)
    expect(model.visualOrder(s)).toEqual([p.id, x.id, z.id])
    expect(model.visualOrder(s, { includeCollapsed: true })).toEqual([p.id, x.id, y.id, z.id])
    model.activateTab(x.id)
    expect(model.closeTab(x.id)).toBe(z.id) // skips hidden y
    model.activateTab(z.id)
    expect(model.closeTab(z.id)).toBe(p.id) // above, skipping hidden y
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
  it('reopen falls back when folder/space is gone', () => {
    const { model } = makeModel()
    const s0 = sid(model, 0)
    const t = model.createTab({ url: 'https://a' })
    const f = model.createFolder({ spaceId: s0, tabIds: [t.id] })
    model.closeTab(t.id)
    model.deleteFolder(f.id)
    const r = model.reopenClosedTab()!
    expect(r.folderId).toBeNull()
    // closed tab from a deleted Space is dropped
    model.activateSpace(sid(model, 1))
    const u = model.createTab({ url: 'https://b' })
    model.closeTab(u.id)
    model.deleteSpace(sid(model, 1))
    expect(model.reopenClosedTab()).toBeNull()
    assertDense(model)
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

describe('pinning and moving', () => {
  it('pin sets pinnedUrl, clears folder; unpin clears pinnedUrl and goes to top of loose', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s = model.activeSpaceId!
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    const f = model.createFolder({ spaceId: s, tabIds: [b.id] })
    model.pinTab(b.id)
    expect(model.getTab(b.id)).toMatchObject({ pinned: true, pinnedUrl: 'https://b', folderId: null })
    expect(model.getFolder(f.id)).toBeDefined()
    model.pinTab(a.id)
    expect(model.getTab(a.id)!.order).toBe(1)
    model.unpinTab(b.id)
    expect(model.getTab(b.id)).toMatchObject({ pinned: false, folderId: null })
    expect(model.getTab(b.id)!.pinnedUrl).toBeUndefined()
    expect(model.getTab(b.id)!.order).toBe(0)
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
    expect(() => model.moveTab(a.id, { folderId: 'x', index: 0 })).toThrow(ModelError)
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
  it('moveTab between folder, loose, Spaces keeps both containers dense', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s0 = sid(model, 0)
    const s1 = sid(model, 1)
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => model.createTab({ url: `https://${x}` })) as [any, any, any, any]
    const f = model.createFolder({ spaceId: s0, tabIds: [a.id, b.id] })
    model.moveTab(c.id, { folderId: f.id, index: 1 })
    expect(model.tabs.filter((t) => t.folderId === f.id).sort((x, y) => x.order - y.order).map((t) => t.id)).toEqual([a.id, c.id, b.id])
    model.moveTab(c.id, { folderId: null, index: 0 })
    expect(model.looseList(s0)[0]).toEqual({ type: 'tab', id: c.id })
    model.activateTab(d.id)
    model.moveTab(d.id, { spaceId: s1, index: 0 })
    expect(model.getTab(d.id)!.spaceId).toBe(s1)
    expect(model.activeTabBySpace[s0]).not.toBe(d.id)
    expect(() => model.moveTab(d.id, { spaceId: s1, folderId: f.id, index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab(d.id, { spaceId: 'x', index: 0 })).toThrow(ModelError)
    expect(() => model.moveTab('x', { index: 0 })).toThrow(ModelError)
    assertDense(model)
  })
  it('index is clamped', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const a = model.createTab({ url: 'https://a' })
    model.createTab({ url: 'https://b' })
    model.moveTab(a.id, { index: 99 })
    expect(model.getTab(a.id)!.order).toBe(1)
    model.moveTab(a.id, { index: -5 })
    expect(model.getTab(a.id)!.order).toBe(0)
  })

  it('random move sequences keep ordering dense (property)', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rnd = prng(seed)
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!
      const { model } = makeModel({ settings: { tabs: { newTabPosition: rnd() < 0.5 ? 'top' : 'bottom' } } })
      for (let step = 0; step < 150; step++) {
        const spaces = model.spaces.map((s) => s.id)
        const tabs = model.tabs.map((t) => t.id)
        const r = rnd()
        try {
          if (r < 0.2 || tabs.length < 3) model.createTab({ spaceId: pick(spaces), url: `https://${step}`, activate: rnd() < 0.5 })
          else if (r < 0.28) model.createFolder({ spaceId: pick(spaces), tabIds: rnd() < 0.5 ? [pick(tabs)] : [] })
          else if (r < 0.33 && model.folders.length) model.deleteFolder(pick(model.folders).id)
          else if (r < 0.38) model.closeTab(pick(tabs))
          else if (r < 0.42) model.reopenClosedTab()
          else if (r < 0.46) model.pinTab(pick(tabs))
          else if (r < 0.5) model.unpinTab(pick(tabs))
          else if (r < 0.52) model.toggleFolder(pick([...model.folders, ...[undefined]])?.id ?? 'x')
          else {
            const spaceId = rnd() < 0.7 ? undefined : pick(spaces)
            const folders = model.folders.filter((f) => f.spaceId === (spaceId ?? model.getTab(pick(tabs))!.spaceId))
            const opts: Parameters<typeof model.moveTab>[1] = { index: Math.floor(rnd() * 8) - 1 }
            if (spaceId) opts.spaceId = spaceId
            const k = rnd()
            if (k < 0.2) opts.pinned = true
            else if (k < 0.4) opts.pinned = false
            if (k > 0.5 && k < 0.8) opts.folderId = null
            else if (k >= 0.8 && folders.length) opts.folderId = pick(folders).id
            model.moveTab(pick(tabs), opts)
          }
        } catch (e) {
          if (!(e instanceof ModelError)) throw e // invalid combos are allowed to be rejected
        }
        assertDense(model)
        // active pointers always valid
        for (const [s, t] of Object.entries(model.activeTabBySpace)) expect(model.getTab(t)?.spaceId).toBe(s)
      }
    }
  })
})

describe('folders', () => {
  it('create defaults, takes position of first member, preserves member order', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s = model.activeSpaceId!
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => model.createTab({ url: `https://${x}` })) as [any, any, any, any]
    const f = model.createFolder({ spaceId: s, tabIds: [c.id, b.id] })
    expect(f.name).toBe('New Folder')
    expect(model.looseList(s)).toEqual([
      { type: 'tab', id: a.id },
      { type: 'folder', id: f.id },
      { type: 'tab', id: d.id },
    ])
    expect(model.visualOrder(s)).toEqual([a.id, c.id, b.id, d.id])
    assertDense(model)
  })
  it('empty folder goes on top; validation', () => {
    const { model } = makeModel()
    const s = model.activeSpaceId!
    const t = model.createTab({ url: 'https://a' })
    const f = model.createFolder({ spaceId: s, name: 'F' })
    expect(model.looseList(s)[0]).toEqual({ type: 'folder', id: f.id })
    model.pinTab(t.id)
    expect(() => model.createFolder({ spaceId: s, tabIds: [t.id] })).toThrow(ModelError)
    expect(() => model.createFolder({ spaceId: 'x' })).toThrow(ModelError)
    expect(() => model.createFolder({ spaceId: s, tabIds: ['x'] })).toThrow(ModelError)
    expect(() => model.createFolder({ spaceId: s, name: '  ' })).toThrow(ModelError)
    const o = model.createTab({ spaceId: sid(model, 1), url: 'https://o', activate: false })
    expect(() => model.createFolder({ spaceId: s, tabIds: [o.id] })).toThrow(ModelError)
  })
  it('moving tabs from another folder renumbers that folder', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s = model.activeSpaceId!
    const [a, b, c] = ['a', 'b', 'c'].map((x) => model.createTab({ url: `https://${x}` })) as [any, any, any]
    const f1 = model.createFolder({ spaceId: s, tabIds: [a.id, b.id, c.id] })
    model.createFolder({ spaceId: s, tabIds: [b.id] })
    expect(model.tabs.filter((t) => t.folderId === f1.id).map((t) => t.order).sort()).toEqual([0, 1])
    assertDense(model)
  })
  it('rename, toggle, delete keeps relative order in place', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const s = model.activeSpaceId!
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => model.createTab({ url: `https://${x}` })) as [any, any, any, any]
    const f = model.createFolder({ spaceId: s, tabIds: [b.id, c.id] })
    expect(model.renameFolder(f.id, ' R ').name).toBe('R')
    expect(() => model.renameFolder(f.id, '')).toThrow(ModelError)
    expect(model.toggleFolder(f.id)).toBe(true)
    expect(model.toggleFolder(f.id)).toBe(false)
    model.deleteFolder(f.id)
    expect(model.looseList(s).map((i) => i.id)).toEqual([a.id, b.id, c.id, d.id])
    expect(model.getFolder(f.id)).toBeUndefined()
    expect(model.getTab(b.id)!.folderId).toBeNull()
    expect(() => model.deleteFolder(f.id)).toThrowError(expect.objectContaining({ code: 'folder_not_found' }))
    assertDense(model)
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
      folders: [],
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
