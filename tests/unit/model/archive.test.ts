import { describe, expect, it } from 'vitest'
import {
  BrowserModel,
  adjustForClosedTime,
  archiveTabs,
  buildArchiveToast,
  selectTabsToArchive,
  tabsToLoadOnLaunch,
} from '../../../src/main/model'
import type { Tab } from '../../../src/shared/model'
import { DEFAULT_SETTINGS, mergeSettings, type DeepPartial, type Settings } from '../../../src/shared/settings'
import { H, makeModel } from './helpers'

const A = DEFAULT_SETTINGS.archive
const tab = (id: string, lastFocusedAt: number, extra: Partial<Tab> = {}): Tab => ({
  id,
  spaceId: 's',
  folderId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  order: 0,
  createdAt: 0,
  lastFocusedAt,
  ...extra,
})
const sel = (tabs: Tab[], now: number, o: { active?: string[]; audible?: string[]; archive?: Partial<typeof A> } = {}) =>
  selectTabsToArchive({
    tabs,
    activeTabIds: o.active ?? [],
    audibleTabIds: o.audible ?? [],
    now,
    archive: { ...A, ...o.archive },
  })

describe('selectTabsToArchive', () => {
  it('threshold is inclusive at afterHours', () => {
    const now = 100 * H
    const tabs = [tab('old', now - 12 * H), tab('young', now - 12 * H + 1)]
    expect(sel(tabs, now)).toEqual(['old'])
  })
  it('exempts pinned, active, audible (when set)', () => {
    const now = 100 * H
    const old = now - 20 * H
    const tabs = [tab('pin', old, { pinned: true, pinnedUrl: 'x' }), tab('act', old), tab('aud', old), tab('x', old)]
    expect(sel(tabs, now, { active: ['act'], audible: ['aud'] })).toEqual(['x'])
    expect(sel(tabs, now, { active: ['act'], audible: ['aud'], archive: { exemptAudible: false } })).toEqual(['aud', 'x'])
  })
  it('disabled -> nothing', () => {
    expect(sel([tab('a', 0)], 100 * H, { archive: { enabled: false } })).toEqual([])
  })
  it('custom afterHours', () => {
    const now = 100 * H
    const tabs = [tab('a', now - 2 * H), tab('b', now - 0.5 * H)]
    expect(sel(tabs, now, { archive: { afterHours: 1 } })).toEqual(['a'])
    expect(sel(tabs, now, { archive: { afterHours: 0.25 } })).toEqual(['a', 'b'])
    expect(sel(tabs, now, { archive: { afterHours: 24 } })).toEqual([])
  })
})

describe('adjustForClosedTime', () => {
  it('on: unchanged', () => {
    const tabs = [tab('a', 10)]
    expect(adjustForClosedTime(tabs, { lastSeenAt: 10, now: 100, countClosedTime: true })).toEqual(tabs)
  })
  it('off: shifts by gap, only tabs focused at or before lastSeenAt; does not mutate', () => {
    const tabs = [tab('a', 10), tab('b', 50), tab('future', 80)]
    const out = adjustForClosedTime(tabs, { lastSeenAt: 50, now: 100, countClosedTime: false })
    expect(out.map((t) => t.lastFocusedAt)).toEqual([60, 100, 80])
    expect(tabs[0]!.lastFocusedAt).toBe(10)
  })
  it('negative gap (clock skew) is ignored', () => {
    const tabs = [tab('a', 10)]
    expect(adjustForClosedTime(tabs, { lastSeenAt: 100, now: 50, countClosedTime: false })[0]!.lastFocusedAt).toBe(10)
  })
})

/** Simulates a launch: new model from persisted JSON, optional closed-time adjust, then archive pass. */
function launch(json: string, opts: { now: number; lastSeenAt: number; settings?: DeepPartial<Settings> }) {
  const settings = mergeSettings(DEFAULT_SETTINGS, opts.settings ?? {})
  const data = JSON.parse(json)
  let n = 1000
  const model = new BrowserModel(data, { now: () => opts.now, newId: () => `n${++n}`, settings: () => settings })
  const adjusted = adjustForClosedTime(model.tabs, {
    lastSeenAt: opts.lastSeenAt,
    now: opts.now,
    countClosedTime: settings.archive.countClosedTime,
  })
  model.applyLastFocused(adjusted)
  const ids = selectTabsToArchive({
    tabs: model.tabs,
    activeTabIds: model.activeTabId ? [model.activeTabId] : [],
    audibleTabIds: [],
    now: opts.now,
    archive: settings.archive,
  })
  return { model, archived: archiveTabs(model, ids, 'auto') }
}

describe('archive across restarts', () => {
  function build() {
    const { model, clock } = makeModel()
    const stale = model.createTab({ url: 'https://stale' })
    const pinned = model.createTab({ url: 'https://pin' })
    model.pinTab(pinned.id)
    const active = model.createTab({ url: 'https://active' }) // stamps stale (losing) at t0
    const t0 = clock.t
    const json = JSON.stringify({
      spaces: model.spaces,
      folders: model.folders,
      tabs: model.tabs,
      activeSpaceId: model.activeSpaceId,
      activeTabBySpace: model.activeTabBySpace,
    })
    return { json, t0, stale, pinned, active }
  }

  it('closed 13h, countClosedTime on -> archived at launch', () => {
    const { json, t0, stale, pinned, active } = build()
    const { model, archived } = launch(json, { now: t0 + 13 * H, lastSeenAt: t0 })
    expect(archived.map((a) => a.id)).toEqual([stale.id])
    expect(model.getTab(pinned.id)).toBeDefined()
    expect(model.getTab(active.id)).toBeDefined()
    expect(archived[0]).toMatchObject({ reason: 'auto', url: 'https://stale', archivedAt: t0 + 13 * H })
    expect(model.drainChanges().delete.tabs).toEqual([stale.id])
  })
  it('closed 13h, countClosedTime off -> not archived', () => {
    const { json, t0 } = build()
    const { archived, model } = launch(json, { now: t0 + 13 * H, lastSeenAt: t0, settings: { archive: { countClosedTime: false } } })
    expect(archived).toEqual([])
    // the shift is persisted as an upsert
    expect(model.drainChanges().upsert.tabs.length).toBeGreaterThan(0)
  })
  it('closed 11h then open 1h+ -> archived (on)', () => {
    const { json, t0, stale } = build()
    expect(launch(json, { now: t0 + 11 * H, lastSeenAt: t0 }).archived).toEqual([])
    const later = launch(json, { now: t0 + 11 * H + 1 * H + 1, lastSeenAt: t0 })
    expect(later.archived.map((a) => a.id)).toEqual([stale.id])
  })
  it('closed 11h then open 1h+ with off -> still not archived; archived after 12h open', () => {
    const { json, t0, stale } = build()
    const s = { archive: { countClosedTime: false } }
    const first = launch(json, { now: t0 + 11 * H, lastSeenAt: t0, settings: s })
    expect(first.archived).toEqual([])
    const stored = JSON.stringify({ spaces: first.model.spaces, folders: [], tabs: first.model.tabs, activeSpaceId: first.model.activeSpaceId, activeTabBySpace: first.model.activeTabBySpace })
    // an hour later in the same session
    expect(launch(stored, { now: t0 + 12 * H, lastSeenAt: t0 + 12 * H, settings: s }).archived).toEqual([])
    const done = launch(stored, { now: t0 + 11 * H + 12 * H, lastSeenAt: t0 + 11 * H + 12 * H, settings: s })
    expect(done.archived.map((a) => a.id)).toEqual([stale.id])
  })
  it('disabled setting archives nothing', () => {
    const { json, t0 } = build()
    expect(launch(json, { now: t0 + 100 * H, lastSeenAt: t0, settings: { archive: { enabled: false } } }).archived).toEqual([])
  })
})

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
    expect(buildArchiveToast([rec('a')])).toMatchObject({ kind: 'archived', text: '1 tab archived · Restore', archivedIds: ['a'] })
    expect(buildArchiveToast([rec('a'), rec('b'), rec('c')])!.text).toBe('3 tabs archived · Restore')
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
