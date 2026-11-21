import { describe, expect, it } from 'vitest'
import {
  archiveTabs,
  buildArchiveToast,
  tabsToLoadOnLaunch,
} from '../../../src/main/model'
import type { Tab } from '../../../src/shared/model'
import { H, makeModel } from './helpers'

describe('archiveTabs / toast / restore', () => {
  it('removes tabs, fixes active pointer, ignores unknown ids', () => {
    const { model } = makeModel({ settings: { tabs: { newTabPosition: 'bottom' } } })
    const a = model.createTab({ url: 'https://a' })
    const b = model.createTab({ url: 'https://b' })
    const recs = archiveTabs(model, [b.id, 'nope'], 'manual')
    expect(recs.map((r) => r.id)).toEqual([b.id])
    expect(recs[0]!.reason).toBe('manual')
    expect(model.activeTabId).toBe(a.id)
    expect(model.closedTabCount).toBe(0)
  })
  it('toast text', () => {
    const rec = (id: string) => ({ id, spaceId: 's', url: 'u', title: 't', archivedAt: 5, reason: 'auto' as const })
    expect(buildArchiveToast([])).toBeNull()
    expect(buildArchiveToast([rec('a')])).toMatchObject({ kind: 'archived', text: '1 tab archived', archivedIds: ['a'] })
    expect(buildArchiveToast([rec('a'), rec('b'), rec('c')])!.text).toBe('3 tabs archived')
    expect(buildArchiveToast([rec('a')], 'tid')!.id).toBe('tid')
  })
  it('restoreArchived returns the tab fresh (not instantly re-archivable)', () => {
    const { model, clock } = makeModel()
    const t = model.createTab({ url: 'https://a' })
    model.createTab({ url: 'https://b' })
    clock.t += 20 * H
    const [rec] = archiveTabs(model, [t.id], 'auto')
    const back = model.restoreArchived(rec!)
    expect(back.lastFocusedAt).toBe(clock.t)
    expect(back.order).toBe(0)
    expect(() => model.restoreArchived(rec!)).toThrow()
  })
})

describe('tabsToLoadOnLaunch', () => {
  it('only the active tab of the active Space', () => {
    const { model } = makeModel()
    model.createTab({ url: 'https://a' })
    model.createTab({ spaceId: model.spaces[1]!.id, url: 'https://b', activate: false })
    const act = model.createTab({ url: 'https://c' })
    expect(tabsToLoadOnLaunch(model)).toEqual([act.id])
  })
  it('empty when none', () => {
    const { model } = makeModel()
    expect(tabsToLoadOnLaunch(model)).toEqual([])
    const { model: e } = makeModel({ init: {} })
    expect(tabsToLoadOnLaunch(e)).toEqual([])
  })
})
