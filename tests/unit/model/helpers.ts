import type { Settings } from '../../../src/shared/settings'
import { DEFAULT_SETTINGS, mergeSettings, type DeepPartial } from '../../../src/shared/settings'
import { BrowserModel, type ModelInit } from '../../../src/main/model'

export const H = 3600e3

export function makeModel(opts: { init?: ModelInit; settings?: DeepPartial<Settings>; start?: number; seed?: boolean } = {}) {
  const clock = { t: opts.start ?? 1_000_000_000 }
  let n = 0
  const settings = mergeSettings(DEFAULT_SETTINGS, opts.settings ?? {})
  const model = new BrowserModel(opts.init ?? {}, {
    now: () => clock.t,
    newId: () => `id${++n}`,
    settings: () => settings,
  })
  if (opts.seed !== false && !opts.init) model.seedIfEmpty()
  return { model, clock, settings }
}

/** Checks dense ordering of every container, depth <= 2, locking and parent invariants. */
export function assertDense(model: BrowserModel) {
  const errs: string[] = []
  const dense = (name: string, orders: number[]) => {
    const sorted = [...orders].sort((a, b) => a - b)
    if (!sorted.every((o, i) => o === i)) errs.push(`${name}: ${sorted.join(',')}`)
  }
  for (const s of model.spaces) {
    const mine = model.openTabs.filter((t) => t.spaceId === s.id)
    dense(`pinned ${s.id}`, mine.filter((t) => t.pinned).map((t) => t.order))
    const folders = model.folders.filter((f) => f.spaceId === s.id)
    // The top level mixes loose tabs and folders in one dense sequence.
    dense(`top ${s.id}`, [...mine.filter((t) => !t.pinned && !t.parentId && !t.folderId).map((t) => t.order), ...folders.map((f) => f.order)])
    for (const f of folders) dense(`folder ${f.id}`, mine.filter((t) => t.folderId === f.id).map((t) => t.order))
  }
  const parents = new Set(model.openTabs.filter((t) => t.parentId).map((t) => t.parentId!))
  for (const pid of parents) dense(`children of ${pid}`, model.openTabs.filter((t) => t.parentId === pid).map((t) => t.order))
  for (const t of model.openTabs) {
    if (t.folderId) {
      const f = model.getFolder(t.folderId)
      if (!f) errs.push(`tab ${t.id} in missing folder ${t.folderId}`)
      else if (f.spaceId !== t.spaceId) errs.push(`tab ${t.id} in a folder of another Space`)
      if (t.pinned || t.parentId) errs.push(`tab ${t.id} in a folder but locked or a subpage`)
    }
    if (t.pinned !== (t.pinnedUrl !== undefined)) errs.push(`tab ${t.id} pinnedUrl mismatch`)
    if (t.pinned && t.parentId) errs.push(`locked tab ${t.id} has a parent`)
    if (t.pinned && parents.has(t.id)) errs.push(`locked tab ${t.id} has children`)
    if (t.parentId) {
      const p = model.getTab(t.parentId)
      if (!p) errs.push(`tab ${t.id} orphaned (parent ${t.parentId} missing)`)
      else {
        if (p.parentId) errs.push(`depth > 2 at ${t.id}`)
        if (p.spaceId !== t.spaceId) errs.push(`tab ${t.id} parent in other Space`)
        if (p.pinned) errs.push(`tab ${t.id} under locked parent`)
      }
    }
  }
  if (errs.length) throw new Error('Ordering invariant violated: ' + errs.join(' | '))
}

/** mulberry32 */
export function prng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
