import { describe, expect, it } from 'vitest'
import { archiveTabs, selectTabsToArchive } from '../../../src/main/model'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'
import { assertDense, H, makeModel } from './helpers'

function setup() {
  const ctx = makeModel()
  const { model } = ctx
  const sid = model.spaces[0]!.id
  const a = model.createTab({ url: 'https://a.com', activate: false })
  const b = model.createTab({ url: 'https://b.com', activate: false })
  const c = model.createTab({ url: 'https://c.com', activate: false })
  return { ...ctx, sid, a, b, c }
}

describe('snoozeTab / unsnoozeTab', () => {
  it('hides the tab from visualOrder, keeps the record, and renumbers', () => {
    const { model, sid, a, b, c, clock } = setup()
    const before = model.visualOrder(sid)
    model.snoozeTab(b.id, clock.t + H)
    expect(model.visualOrder(sid)).toEqual(before.filter((i) => i !== b.id))
    expect(model.getTab(b.id)?.snoozedUntil).toBe(clock.t + H)
    expect(model.openTabs.map((t) => t.id)).not.toContain(b.id)
    expect(model.snoozedTabs.map((t) => t.id)).toEqual([b.id])
    assertDense(model)
    expect([a.id, c.id].every((i) => model.visualOrder(sid).includes(i))).toBe(true)
  })

  it('refuses locked tabs', () => {
    const { model, a } = setup()
    model.lockTab(a.id)
    expect(() => model.snoozeTab(a.id, 5)).toThrowError(expect.objectContaining({ code: 'locked' }))
  })

  it('promotes children like closing', () => {
    const { model, sid, a } = setup()
    const k1 = model.createTab({ url: 'https://k1.com', parentId: a.id, activate: false })
    const k2 = model.createTab({ url: 'https://k2.com', parentId: a.id, activate: false })
    model.snoozeTab(a.id, 99)
    expect(model.getTab(k1.id)?.parentId).toBeNull()
    expect(model.getTab(k2.id)?.parentId).toBeNull()
    expect(model.visualOrder(sid)).toContain(k1.id)
    assertDense(model)
  })

  it('picks the next tab when the active one is snoozed, and clears when none is left', () => {
    const { model, sid, b } = setup()
    const order = model.visualOrder(sid)
    model.activateTab(b.id)
    const next = model.snoozeTab(b.id, 99)
    const expected = order[order.indexOf(b.id) + 1] ?? order[order.indexOf(b.id) - 1]
    expect(next).toBe(expected)
    expect(model.activeTabId).toBe(expected)
    for (const t of model.openTabs.filter((t) => t.spaceId === sid)) model.snoozeTab(t.id, 99)
    expect(model.activeTabBySpace[sid]).toBeUndefined()
  })

  it('unsnooze puts it at the top of its Space, clears snoozedUntil, optionally activates', () => {
    const { model, sid, a, b, clock } = setup()
    model.snoozeTab(b.id, clock.t + 10)
    clock.t += 100
    const t = model.unsnoozeTab(b.id, { activate: true })
    expect(t.snoozedUntil).toBeUndefined()
    expect(model.getTab(b.id)?.snoozedUntil).toBeUndefined()
    const order = model.visualOrder(sid)
    expect(order[0]).toBe(b.id)
    expect(model.activeTabId).toBe(b.id)
    expect(model.getTab(b.id)?.lastFocusedAt).toBe(clock.t)
    expect(order).toContain(a.id)
    assertDense(model)
  })

  it('unsnooze without activate leaves the active tab alone', () => {
    const { model, a, b } = setup()
    model.activateTab(a.id)
    model.snoozeTab(b.id, 99)
    model.unsnoozeTab(b.id)
    expect(model.activeTabId).toBe(a.id)
  })

  it('activating a snoozed tab wakes it', () => {
    const { model, sid, b } = setup()
    model.snoozeTab(b.id, 99)
    model.activateTab(b.id)
    expect(model.getTab(b.id)?.snoozedUntil).toBeUndefined()
    expect(model.visualOrder(sid)).toContain(b.id)
  })

  it('dueSnoozed returns only tabs whose time has passed, soonest first', () => {
    const { model, a, b, c, clock } = setup()
    model.snoozeTab(a.id, clock.t + 3 * H)
    model.snoozeTab(b.id, clock.t + 1 * H)
    model.snoozeTab(c.id, clock.t + 2 * H)
    expect(model.dueSnoozed(clock.t)).toEqual([])
    expect(model.dueSnoozed(clock.t + 2 * H)).toEqual([b.id, c.id])
    expect(model.dueSnoozed(clock.t + 9 * H)).toEqual([b.id, c.id, a.id])
  })

  it('snoozedUntil is drained for persistence', () => {
    const { model, b, clock } = setup()
    model.drainChanges()
    model.snoozeTab(b.id, clock.t + 5)
    const batch = model.drainChanges()
    expect(batch.upsert.tabs.find((t) => t.id === b.id)?.snoozedUntil).toBe(clock.t + 5)
  })
})

describe('auto-archive exemption', () => {
  it('skips snoozed tabs', () => {
    const { model, b, c, clock } = setup()
    model.snoozeTab(b.id, clock.t + 100 * H)
    const ids = selectTabsToArchive({
      tabs: model.tabs,
      activeTabIds: [],
      audibleTabIds: [],
      now: clock.t + 1000 * H,
      archive: DEFAULT_SETTINGS.archive,
    })
    expect(ids).not.toContain(b.id)
    expect(ids).toContain(c.id)
  })
})

describe('restore under the old parent', () => {
  it('records parentId and restores as the LAST child', () => {
    const { model, a } = setup()
    const k1 = model.createTab({ url: 'https://k1.com', parentId: a.id, activate: false })
    const k2 = model.createTab({ url: 'https://k2.com', parentId: a.id, activate: false })
    const [rec] = archiveTabs(model, [k1.id], 'manual')
    expect(rec!.parentId).toBe(a.id)
    const back = model.restoreArchived(rec!)
    expect(back.parentId).toBe(a.id)
    expect(model.childrenOf(a.id)).toEqual([k2.id, k1.id])
    assertDense(model)
  })

  it('falls back to the top of the list when the parent is gone, locked, nested or in another Space', () => {
    const { model, sid, a, b } = setup()
    const k = model.createTab({ url: 'https://k.com', parentId: a.id, activate: false })
    const [rec] = archiveTabs(model, [k.id], 'manual')
    // parent gone
    model.closeTab(a.id)
    expect(model.restoreArchived({ ...rec! }).parentId).toBeNull()
    model.removeTabs([k.id])
    // parent locked
    model.lockTab(b.id)
    expect(model.restoreArchived({ ...rec!, parentId: b.id }).parentId).toBeNull()
    expect(model.visualOrder(sid).filter((i) => !model.getTab(i)!.pinned)[0]).toBe(k.id)
    model.removeTabs([k.id])
    // parent in another Space
    const other = model.createSpace({ name: 'Other', color: '#112233' })
    const p2 = model.createTab({ spaceId: other.id, url: 'https://p2.com', activate: false })
    expect(model.restoreArchived({ ...rec!, parentId: p2.id }).parentId).toBeNull()
    model.removeTabs([k.id])
    // parent is itself a subpage
    const p3 = model.createTab({ url: 'https://p3.com', activate: false })
    const sub = model.createTab({ url: 'https://sub.com', parentId: p3.id, activate: false })
    expect(model.restoreArchived({ ...rec!, parentId: sub.id }).parentId).toBeNull()
    assertDense(model)
  })
})
