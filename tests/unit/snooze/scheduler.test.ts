import { describe, expect, it } from 'vitest'
import { buildWakeToast, SNOOZE_CHECK_MS, SnoozeScheduler } from '../../../src/main/snooze/scheduler'
import { BrowserModel } from '../../../src/main/model'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'

function fake(model: BrowserModel, clock: { t: number }) {
  let fn: (() => void) | null = null
  const woken: string[][] = []
  const s = new SnoozeScheduler({
    due: (t) => model.dueSnoozed(t),
    onDue: (ids) => {
      woken.push(ids)
      for (const id of ids) model.unsnoozeTab(id)
    },
    now: () => clock.t,
    setInterval: (f, ms) => {
      expect(ms).toBe(SNOOZE_CHECK_MS)
      fn = f
      return 1
    },
    clearInterval: () => {
      fn = null
    },
  })
  return {
    s,
    woken,
    advance: (ms: number) => {
      clock.t += ms
      fn?.()
    },
    running: () => fn !== null,
  }
}

function mk(start = 1_000) {
  const clock = { t: start }
  let n = 0
  const model = new BrowserModel({}, { now: () => clock.t, newId: () => `t${++n}`, settings: () => DEFAULT_SETTINGS })
  model.seedIfEmpty()
  return { model, clock }
}

describe('SnoozeScheduler', () => {
  it('wakes tabs when their time passes (30s ticks)', () => {
    const { model, clock } = mk()
    const a = model.createTab({ url: 'https://a.com', activate: false })
    model.snoozeTab(a.id, clock.t + 45_000)
    const f = fake(model, clock)
    f.s.start()
    expect(f.woken).toEqual([])
    f.advance(30_000)
    expect(f.woken).toEqual([])
    f.advance(30_000)
    expect(f.woken).toEqual([[a.id]])
    f.advance(30_000)
    expect(f.woken).toHaveLength(1)
  })

  it('wakes snoozes that expired while closed, immediately on start, as one batch', () => {
    const { model, clock } = mk()
    const a = model.createTab({ url: 'https://a.com', activate: false })
    const b = model.createTab({ url: 'https://b.com', activate: false })
    model.snoozeTab(a.id, 500)
    model.snoozeTab(b.id, 800)
    clock.t = 10_000_000
    const f = fake(model, clock)
    f.s.start()
    expect(f.woken).toEqual([[a.id, b.id]])
  })

  it('stop clears the timer and start is idempotent', () => {
    const { model, clock } = mk()
    const f = fake(model, clock)
    f.s.start()
    f.s.start()
    expect(f.running()).toBe(true)
    f.s.stop()
    expect(f.running()).toBe(false)
  })
})

describe('buildWakeToast', () => {
  it('single and batched text, one toast per batch', () => {
    const one = buildWakeToast(['a'], ['Kerr metric'], 5)!
    expect(one).toMatchObject({ kind: 'snoozed', text: '“Kerr metric” is back', tabId: 'a', archivedIds: [] })
    const many = buildWakeToast(['a', 'b', 'c'], ['x', 'y', 'z'], 5)!
    expect(many.text).toBe('3 snoozed tabs are back')
    expect(buildWakeToast([], [], 5)).toBeNull()
  })
})
