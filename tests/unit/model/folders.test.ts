import { describe, expect, it } from 'vitest'
import { DEFAULT_FOLDER_NAME } from '../../../src/shared/model'
import { assertDense, makeModel, prng } from './helpers'

/** A Space with tabs a..e at the top level, in order. */
function setup(n = 5) {
  const ctx = makeModel()
  const { model } = ctx
  const space = model.spaces[0]!.id
  for (const t of model.tabs) model.removeTabs([t.id])
  const ids = 'abcde'
    .slice(0, n)
    .split('')
    .map((c) => {
      const tab = model.createTab({ spaceId: space, url: `https://${c}.test/`, activate: false })
      return tab.id
    })
  // whatever newTabPosition is: reorder so ids are in a..e order
  ids.forEach((id, i) => model.moveTab(id, { index: i }))
  return { ...ctx, space, ids }
}

const topSeq = (model: ReturnType<typeof setup>['model'], space: string) =>
  [...model.openTabs.filter((t) => t.spaceId === space && !t.pinned && !t.parentId && !t.folderId), ...model.folders.filter((f) => f.spaceId === space)]
    .sort((a, b) => a.order - b.order)
    .map((x) => x.id)

describe('folders: create', () => {
  it('takes the slot of the first swallowed tab and keeps the given order inside', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[3]!, ids[1]!] })
    expect(f.name).toBe(DEFAULT_FOLDER_NAME)
    expect(topSeq(model, space)).toEqual([ids[0], f.id, ids[2], ids[4]])
    expect(model.tabs.filter((t) => t.folderId === f.id).sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual([ids[3], ids[1]])
    assertDense(model)
  })
  it('an empty folder goes to the top, or to the requested index', () => {
    const { model, space, ids } = setup(3)
    const top = model.createFolder({ spaceId: space, name: ' Reading ' })
    expect(top.name).toBe('Reading')
    expect(topSeq(model, space)[0]).toBe(top.id)
    const mid = model.createFolder({ spaceId: space, index: 2 })
    expect(topSeq(model, space)).toEqual([top.id, ids[0], mid.id, ids[1], ids[2]])
    assertDense(model)
  })
  it('skips locked tabs and subpages; a parent brings its subpages along', () => {
    const { model, space, ids } = setup()
    model.lockTab(ids[0]!)
    model.moveTab(ids[2]!, { parentId: ids[1]!, index: 0 })
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!, ids[1]!, ids[2]!] })
    const inside = model.tabs.filter((t) => t.folderId === f.id).map((t) => t.id)
    expect(inside).toEqual([ids[1]]) // locked skipped, subpage skipped (it follows its parent)
    expect(model.getTab(ids[2]!)!.parentId).toBe(ids[1])
    expect(model.getTab(ids[2]!)!.folderId).toBeNull()
    expect(model.childrenOf(ids[1]!)).toEqual([ids[2]])
    assertDense(model)
  })
  it('moving tabs out of another folder closes its gap', () => {
    const { model, space, ids } = setup()
    const a = model.createFolder({ spaceId: space, tabIds: [ids[0]!, ids[1]!, ids[2]!] })
    const b = model.createFolder({ spaceId: space, tabIds: [ids[1]!] })
    expect(model.tabs.filter((t) => t.folderId === a.id).map((t) => t.id).sort()).toEqual([ids[0], ids[2]].sort())
    expect(model.getTab(ids[1]!)!.folderId).toBe(b.id)
    assertDense(model)
  })
})

describe('folders: tab moves', () => {
  it('into a folder, reorder within, and out at a position', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, index: 1 })
    model.moveTab(ids[3]!, { folderId: f.id, index: 0 })
    model.moveTab(ids[0]!, { folderId: f.id, index: 0 })
    expect(model.visualOrder(space)).toEqual([ids[0], ids[3], ids[1], ids[2], ids[4]])
    model.moveTab(ids[3]!, { folderId: f.id, index: 0 }) // reorder inside
    expect(model.tabs.filter((t) => t.folderId === f.id).sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual([ids[3], ids[0]])
    model.moveTab(ids[3]!, { folderId: null, index: 0 }) // out, to the very top
    expect(topSeq(model, space)[0]).toBe(ids[3])
    expect(model.getTab(ids[3]!)!.folderId).toBeNull()
    assertDense(model)
  })
  it('rejects locked tabs, subpages and foreign folders', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space })
    expect(() => model.moveTab(ids[0]!, { pinned: true, folderId: f.id, index: 0 })).toThrow()
    expect(() => model.moveTab(ids[1]!, { parentId: ids[2]!, folderId: f.id, index: 0 })).toThrow()
    const other = model.spaces[1]!.id
    expect(() => model.moveTab(ids[0]!, { spaceId: other, folderId: f.id, index: 0 })).toThrow()
    assertDense(model)
  })
  it('a tab in a folder keeps its folder on a plain reorder, loses it when locked or moved to another Space', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!, ids[1]!] })
    model.moveTab(ids[1]!, { index: 0 })
    expect(model.getTab(ids[1]!)!.folderId).toBe(f.id)
    model.moveTab(ids[1]!, { spaceId: model.spaces[1]!.id, index: 0 })
    expect(model.getTab(ids[1]!)!.folderId).toBeNull()
    model.lockTab(ids[0]!)
    expect(model.getTab(ids[0]!)!.folderId).toBeNull()
    assertDense(model)
  })
  it("a parent's subpages move with it into a folder; indent/outdent stay inside the folder", () => {
    const { model, space, ids } = setup()
    model.moveTab(ids[1]!, { parentId: ids[0]!, index: 0 })
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!, ids[2]!] })
    expect(model.childrenOf(ids[0]!)).toEqual([ids[1]])
    expect(model.visualOrder(space)).toEqual([ids[0], ids[1], ids[2], ids[3], ids[4]])
    model.indent(ids[2]!) // under the previous tab of the folder
    expect(model.getTab(ids[2]!)!.parentId).toBe(ids[0])
    expect(model.getTab(ids[2]!)!.folderId).toBeNull()
    model.outdent(ids[2]!)
    expect(model.getTab(ids[2]!)!.folderId).toBe(f.id)
    expect(model.getTab(ids[2]!)!.parentId).toBeNull()
    assertDense(model)
  })
  it('a tab right after a folder cannot be indented under it', () => {
    const { model, space, ids } = setup(3)
    model.createFolder({ spaceId: space, index: 0 })
    expect(() => model.indent(ids[0]!)).toThrow()
  })
})

describe('folders: collapse, rename, delete, move', () => {
  it('collapsed folders hide their tabs from the visual order (and tab navigation)', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!] })
    expect(model.visualOrder(space)).toEqual(ids)
    model.setFolderCollapsed(f.id, true)
    expect(model.visualOrder(space)).toEqual([ids[0], ids[3], ids[4]])
    expect(model.visualOrder(space, { includeCollapsed: true })).toEqual(ids)
    model.renameFolder(f.id, ' Papers ')
    expect(model.getFolder(f.id)!.name).toBe('Papers')
    expect(() => model.renameFolder(f.id, '  ')).toThrow()
  })
  it('closing the active tab picks a neighbour outside a collapsed folder', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!] })
    model.setFolderCollapsed(f.id, true)
    model.activateTab(ids[3]!)
    expect(model.closeTab(ids[3]!)).toBe(ids[4])
    model.activateTab(ids[4]!)
    expect(model.closeTab(ids[4]!)).toBe(ids[0]) // not a hidden tab inside the folder
  })
  it('deleting a folder puts its tabs back in place, in order', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!, ids[3]!] })
    expect(model.folderTabIds(f.id)).toEqual([ids[1], ids[2], ids[3]])
    model.deleteFolder(f.id)
    expect(model.folders).toHaveLength(0)
    expect(topSeq(model, space)).toEqual(ids)
    assertDense(model)
    const batch = model.drainChanges()
    expect(batch.delete.folders).toEqual([f.id])
  })
  it('folderTabIds includes subpages (what closing the folder archives)', () => {
    const { model, space, ids } = setup()
    model.moveTab(ids[2]!, { parentId: ids[1]!, index: 0 })
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!] })
    expect(model.folderTabIds(f.id)).toEqual([ids[1], ids[2]])
  })
  it('moveFolder reorders among tabs and can carry the folder to another Space', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!, ids[1]!] })
    model.moveFolder(f.id, { index: 3 })
    expect(topSeq(model, space)).toEqual([ids[2], ids[3], ids[4], f.id])
    const other = model.spaces[1]!.id
    model.moveFolder(f.id, { spaceId: other, index: 0 })
    expect(model.getFolder(f.id)!.spaceId).toBe(other)
    expect(model.getTab(ids[0]!)!.spaceId).toBe(other)
    expect(model.getTab(ids[0]!)!.folderId).toBe(f.id)
    expect(topSeq(model, space)).toEqual([ids[2], ids[3], ids[4]])
    assertDense(model)
  })
})

describe('folders: persistence and lifecycle', () => {
  it('changes drain as folder upserts/deletes and a new model loads them back', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, name: 'Keep', tabIds: [ids[1]!] })
    model.setFolderCollapsed(f.id, true)
    const batch = model.drainChanges()
    expect(batch.upsert.folders.map((x) => x.id)).toEqual([f.id])
    expect(batch.upsert.folders[0]).toMatchObject({ name: 'Keep', collapsed: true })
    const again = makeModel({ init: { spaces: [...model.spaces], tabs: [...model.tabs], folders: batch.upsert.folders } }).model
    expect(again.getFolder(f.id)).toMatchObject({ name: 'Keep', collapsed: true, spaceId: space })
    assertDense(again)
  })
  it('snoozing a foldered tab removes it from the folder; waking puts it at the top', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!] })
    model.snoozeTab(ids[1]!, 2_000_000_000)
    expect(model.getTab(ids[1]!)!.folderId).toBeNull()
    model.unsnoozeTab(ids[1]!)
    expect(topSeq(model, space)[0]).toBe(ids[1])
    expect(model.tabs.filter((t) => t.folderId === f.id).map((t) => t.id)).toEqual([ids[2]])
    assertDense(model)
  })
  it('reopening a closed foldered tab puts it back in its folder', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!] })
    model.closeTab(ids[1]!)
    model.reopenClosedTab()
    expect(model.getTab(ids[1]!)!.folderId).toBe(f.id)
    expect(model.tabs.filter((t) => t.folderId === f.id).sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual([ids[1], ids[2]])
    assertDense(model)
  })
  it('closing a parent inside a folder promotes its subpages into the folder', () => {
    const { model, space, ids } = setup()
    model.moveTab(ids[2]!, { parentId: ids[1]!, index: 0 })
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!] })
    model.closeTab(ids[1]!)
    expect(model.getTab(ids[2]!)!.folderId).toBe(f.id)
    expect(model.getTab(ids[2]!)!.parentId).toBeNull()
    assertDense(model)
  })
  it('deleting a Space takes its folders; restoring brings folders and order back', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, name: 'F', tabIds: [ids[1]!, ids[2]!] })
    const before = model.tabs.map((t) => ({ id: t.id, order: t.order, folderId: t.folderId }))
    const { backup } = model.deleteSpace(space)
    expect(model.folders).toHaveLength(0)
    expect(model.drainChanges().delete.folders).toEqual([f.id])
    model.restoreSpace(backup)
    expect(model.getFolder(f.id)).toMatchObject({ name: 'F', spaceId: space })
    expect(model.tabs.filter((t) => t.spaceId === space).map((t) => ({ id: t.id, order: t.order, folderId: t.folderId }))).toEqual(before)
    assertDense(model)
  })
})

describe('duplicate', () => {
  it('lands right below the original in the same folder', () => {
    const { model, space, ids } = setup()
    const f = model.createFolder({ spaceId: space, tabIds: [ids[1]!, ids[2]!] })
    const d = model.duplicateTab(ids[1]!)
    expect(d.url).toBe(model.getTab(ids[1]!)!.url)
    expect(d.id).not.toBe(ids[1])
    expect(d.folderId).toBe(f.id)
    expect(model.tabs.filter((t) => t.folderId === f.id).sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual([ids[1], d.id, ids[2]])
    expect(model.activeTabId).toBe(d.id)
    assertDense(model)
  })
  it('a subpage duplicates under the same parent; a top-level tab right below itself', () => {
    const { model, space, ids } = setup()
    model.moveTab(ids[1]!, { parentId: ids[0]!, index: 0 })
    const d = model.duplicateTab(ids[1]!)
    expect(d.parentId).toBe(ids[0])
    expect(model.childrenOf(ids[0]!)).toEqual([ids[1], d.id])
    const d2 = model.duplicateTab(ids[2]!)
    expect(topSeq(model, space).slice(0, 3)).toEqual([ids[0], ids[2], d2.id])
    assertDense(model)
  })
  it('a locked tab duplicates as a normal tab at the top', () => {
    const { model, space, ids } = setup()
    model.lockTab(ids[0]!)
    const d = model.duplicateTab(ids[0]!)
    expect(d.pinned).toBe(false)
    expect(topSeq(model, space)[0]).toBe(d.id)
    assertDense(model)
  })
})

describe('folders: random operations keep every invariant', () => {
  it('survives 400 random folder/tab operations', () => {
    for (const seed of [1, 2, 3]) {
      const { model, space } = setup(6)
      const rnd = prng(seed)
      const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rnd() * xs.length)]
      for (let i = 0; i < 400; i++) {
        const tabs = model.openTabs.filter((t) => t.spaceId === space)
        const folders = model.folders.filter((f) => f.spaceId === space)
        const op = Math.floor(rnd() * 11)
        try {
          if (op === 0) model.createFolder({ spaceId: space, tabIds: [pick(tabs)?.id, pick(tabs)?.id].filter((x): x is string => !!x), index: Math.floor(rnd() * 5) })
          else if (op === 1 && folders.length) model.deleteFolder(pick(folders)!.id)
          else if (op === 2 && folders.length) model.moveFolder(pick(folders)!.id, { index: Math.floor(rnd() * 6) })
          else if (op === 3 && folders.length) model.setFolderCollapsed(pick(folders)!.id, rnd() < 0.5)
          else if (op === 4 && tabs.length) model.moveTab(pick(tabs)!.id, { folderId: pick([null, ...folders.map((f) => f.id)]), index: Math.floor(rnd() * 5) })
          else if (op === 5 && tabs.length) model.moveTab(pick(tabs)!.id, { parentId: pick([null, ...tabs.map((t) => t.id)]), index: Math.floor(rnd() * 3) })
          else if (op === 6 && tabs.length) model.closeTab(pick(tabs)!.id)
          else if (op === 7 && tabs.length) model.duplicateTab(pick(tabs)!.id)
          else if (op === 8 && tabs.length) (rnd() < 0.5 ? model.lockTab : model.unlockTab).call(model, pick(tabs)!.id)
          else if (op === 9) model.reopenClosedTab()
          else if (op === 10 && tabs.length) model.createTab({ spaceId: space, url: 'https://n.test/', parentId: rnd() < 0.3 ? pick(tabs)!.id : undefined })
        } catch (e) {
          if (!(e instanceof Error) || e.name !== 'ModelError') throw e
        }
        assertDense(model)
      }
    }
  })
})

describe('folders: new tabs go into the current folder (SigmaOS-style)', () => {
  it('a just-created folder receives the next new tabs', () => {
    const { model, space } = setup(3)
    const f = model.createFolder({ spaceId: space, name: 'Research' })
    const t1 = model.createTab({ spaceId: space, url: 'https://one.test/' })
    const t2 = model.createTab({ spaceId: space, url: 'https://two.test/' })
    expect(model.getTab(t1.id)!.folderId).toBe(f.id)
    expect(model.getTab(t2.id)!.folderId).toBe(f.id)
  })
  it('the tab you are on decides: inside a folder -> that folder; a loose tab -> top level', () => {
    const { model, space, ids } = setup(3)
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!] })
    model.activateTab(ids[1]!) // a loose tab
    expect(model.getTab(model.createTab({ spaceId: space, url: 'https://x.test/' }).id)!.folderId).toBeNull()
    model.activateTab(ids[0]!) // inside the folder
    expect(model.getTab(model.createTab({ spaceId: space, url: 'https://y.test/' }).id)!.folderId).toBe(f.id)
  })
  it('opening a folder makes it current; closing it ends that', () => {
    const { model, space, ids } = setup(3)
    const f = model.createFolder({ spaceId: space, tabIds: [ids[0]!] })
    model.activateTab(ids[1]!)
    model.setFolderCollapsed(f.id, true)
    model.setFolderCollapsed(f.id, false) // opened
    expect(model.currentFolder(space)).toBe(f.id)
    expect(model.getTab(model.createTab({ spaceId: space, url: 'https://z.test/' }).id)!.folderId).toBe(f.id)
    model.setFolderCollapsed(f.id, true)
    expect(model.currentFolder(space)).toBeNull()
    expect(model.getTab(model.createTab({ spaceId: space, url: 'https://w.test/' }).id)!.folderId).toBeNull()
  })
  it('subpages, other Spaces, a deleted folder and intoFolder:false never land in it', () => {
    const { model, space, ids } = setup(3)
    const f = model.createFolder({ spaceId: space, name: 'F' })
    const child = model.createTab({ url: 'https://child.test/', parentId: ids[2]! })
    expect(model.getTab(child.id)!.folderId).toBeNull()
    model.createFolder({ spaceId: space, name: 'G' }) // newest folder is current now
    const g = model.currentFolder(space)!
    expect(model.getTab(model.createTab({ spaceId: space, url: 'https://loose.test/', intoFolder: false }).id)!.folderId).toBeNull()
    model.deleteFolder(g)
    expect(model.currentFolder(space)).toBeNull()
    const other = model.createSpace({ name: 'Other', color: '#123456' })
    expect(model.getTab(model.createTab({ spaceId: other.id, url: 'https://o.test/' }).id)!.folderId).toBeNull()
    void f
  })
})

describe('subpages opened from a page', () => {
  it('a subpage goes first under its parent; afterId puts it right after that sibling', () => {
    const { model, space, ids } = setup(2)
    const p = ids[0]!
    const a = model.createTab({ url: 'https://a.test/', parentId: p, activate: false })
    const b = model.createTab({ url: 'https://b.test/', parentId: p, activate: false }) // first: directly under p
    const c = model.createTab({ url: 'https://c.test/', parentId: p, afterId: b.id, activate: false })
    const kids = model.openTabs.filter((t) => t.parentId === p).sort((x, y) => x.order - y.order).map((t) => t.id)
    expect(kids).toEqual([b.id, c.id, a.id])
    void space
  })
})

describe('smart folders', () => {
  it('setting rules files matching loose tabs now; new and navigating tabs follow; others stay put', () => {
    const { model, space, ids } = setup(3)
    const f = model.createFolder({ spaceId: space, name: 'Research' })
    model.setFolderCollapsed(f.id, true) // not "current": new tabs aren't sent there by the open-folder rule
    model.updateTabMeta(ids[1]!, { url: 'https://arxiv.org/abs/1' })
    expect(model.getTab(ids[1]!)!.folderId).toBe(null) // a plain folder takes nothing
    model.setFolderRules(f.id, ['https://www.arXiv.org/', 'junk'])
    expect(model.folders.find((x) => x.id === f.id)!.rules).toEqual(['arxiv.org'])
    expect(model.getTab(ids[1]!)!.folderId).toBe(f.id)
    expect(model.getTab(ids[0]!)!.folderId).toBe(null)
    const t = model.createTab({ spaceId: space, url: 'https://export.arxiv.org/abs/2', activate: false })
    expect(model.getTab(t.id)!.folderId).toBe(f.id)
    model.updateTabMeta(ids[2]!, { url: 'https://arxiv.org/list/gr-qc' })
    expect(model.getTab(ids[2]!)!.folderId).toBe(f.id)
    assertDense(model)
  })
  it('the active tab moving in opens the folder; locked tabs and subpages are never moved; clearing rules stops it', () => {
    const { model, space, ids } = setup(2)
    const f = model.createFolder({ spaceId: space, name: 'Research' })
    model.setFolderCollapsed(f.id, true)
    model.setFolderRules(f.id, ['arxiv.org'])
    model.activateTab(ids[0]!)
    model.updateTabMeta(ids[0]!, { url: 'https://arxiv.org/abs/1' })
    expect(model.folders.find((x) => x.id === f.id)!.collapsed).toBe(false)
    model.lockTab(ids[1]!)
    model.updateTabMeta(ids[1]!, { url: 'https://arxiv.org/abs/9' })
    expect(model.getTab(ids[1]!)!.folderId).toBe(null)
    model.setFolderRules(f.id, [])
    expect(model.folders.find((x) => x.id === f.id)!.rules).toBeUndefined()
    const t = model.createTab({ spaceId: space, url: 'https://arxiv.org/abs/3', activate: false, intoFolder: false })
    expect(model.getTab(t.id)!.folderId).toBe(null)
  })
})

describe('tab groups', () => {
  it('a group is a folder flagged as temporary: unnamed, coloured, holding the given tabs', () => {
    const { model, space, ids } = setup()
    const g = model.createFolder({ tabIds: [ids[1]!, ids[2]!], group: true })
    expect(g).toMatchObject({ group: true, name: '', collapsed: false })
    expect(g.color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(model.openTabs.filter((t) => t.folderId === g.id).map((t) => t.id)).toEqual([ids[1], ids[2]])
    expect(topSeq(model, space)).toEqual([ids[0], g.id, ids[3], ids[4]])
    // The next group in the Space takes a different colour.
    const h = model.createFolder({ tabIds: [ids[3]!], group: true })
    expect(h.color).not.toBe(g.color)
    // A plain folder keeps its default name and has no colour unless one is given.
    const f = model.createFolder({ tabIds: [ids[4]!] })
    expect(f.group).toBeUndefined()
    expect(f.color).toBeUndefined()
    expect(f.name).toBe(DEFAULT_FOLDER_NAME)
    assertDense(model)
  })

  it('a group can stay unnamed or be named; a saved folder cannot lose its name', () => {
    const { model, ids } = setup()
    const g = model.createFolder({ tabIds: [ids[0]!], group: true })
    expect(model.renameFolder(g.id, 'Research').name).toBe('Research')
    expect(model.renameFolder(g.id, '  ').name).toBe('')
    const f = model.createFolder({ tabIds: [ids[1]!], name: 'Kept' })
    expect(() => model.renameFolder(f.id, '  ')).toThrow()
  })

  it('setFolderStyle recolours, saves a group as a folder (naming an unnamed one), and makes a folder temporary', () => {
    const { model, ids } = setup()
    const g = model.createFolder({ tabIds: [ids[0]!], group: true })
    expect(model.setFolderStyle(g.id, { color: '#6b7f99' }).color).toBe('#6b7f99')
    expect(model.setFolderStyle(g.id, { color: 'red' }).color).toBeUndefined() // not a hex: cleared
    const saved = model.setFolderStyle(g.id, { group: false })
    expect(saved.group).toBeUndefined()
    expect(saved.name).toBe(DEFAULT_FOLDER_NAME)
    expect(model.setFolderStyle(g.id, { group: true }).group).toBe(true)
    // Ungrouping (deleting the folder) leaves its tab in place at the top level.
    model.deleteFolder(g.id)
    expect(model.getTab(ids[0]!)!.folderId).toBeNull()
  })
})
