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

/** Checks dense ordering of every container for every space. */
export function assertDense(model: BrowserModel) {
  const errs: string[] = []
  for (const s of model.spaces) {
    const pinned = model.tabs.filter((t) => t.spaceId === s.id && t.pinned).map((t) => t.order)
    const loose = [
      ...model.tabs.filter((t) => t.spaceId === s.id && !t.pinned && !t.folderId).map((t) => t.order),
      ...model.folders.filter((f) => f.spaceId === s.id).map((f) => f.order),
    ]
    const groups: [string, number[]][] = [
      [`pinned ${s.id}`, pinned],
      [`loose ${s.id}`, loose],
      ...model.folders
        .filter((f) => f.spaceId === s.id)
        .map((f): [string, number[]] => [
          `folder ${f.id}`,
          model.tabs.filter((t) => t.folderId === f.id).map((t) => t.order),
        ]),
    ]
    for (const [name, orders] of groups) {
      const sorted = [...orders].sort((a, b) => a - b)
      if (!sorted.every((o, i) => o === i)) errs.push(`${name}: ${sorted.join(',')}`)
    }
  }
  for (const t of model.tabs) {
    if (t.pinned && t.folderId) errs.push(`pinned tab ${t.id} in folder`)
    if (t.folderId && model.getFolder(t.folderId)?.spaceId !== t.spaceId) errs.push(`tab ${t.id} folder space mismatch`)
    if (t.pinned !== (t.pinnedUrl !== undefined)) errs.push(`tab ${t.id} pinnedUrl mismatch`)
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
