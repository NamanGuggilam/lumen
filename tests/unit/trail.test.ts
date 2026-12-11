import { describe, expect, it } from 'vitest'
import { buildTrail, sanitizeTrailSaved, trailDayOf, trailDayRange, trailOrigin, type TrailStep } from '../../src/shared/trail'

const step = (id: number, fromId: number | null, via: TrailStep['via'] = fromId === null ? 'start' : 'link', at = id): TrailStep => ({ id, tabId: 't', spaceId: 's', url: `https://e.example/${id}`, title: String(id), at, fromId, via })

describe('trail', () => {
  it('a step comes from its own tab first, else from the tab that opened it, else nowhere', () => {
    expect(trailOrigin(4, 9)).toEqual({ fromId: 4, via: 'link' })
    expect(trailOrigin(undefined, 9)).toEqual({ fromId: 9, via: 'tab' })
    expect(trailOrigin(undefined, undefined)).toEqual({ fromId: null, via: 'start' })
  })
  it('lays a straight path level and puts branches on rows below', () => {
    // 1 → 2 → 3, with 4 opened in a new tab from 2, then 5 from 4; 6 is a separate start.
    const t = buildTrail([step(1, null), step(2, 1), step(3, 2), step(4, 2, 'tab'), step(5, 4), step(6, null)])
    const at = (id: number) => {
      const n = t.nodes.find((x) => x.step.id === id)!
      return [n.depth, n.row]
    }
    expect([at(1), at(2), at(3), at(4), at(5), at(6)]).toEqual([[0, 0], [1, 0], [2, 0], [2, 1], [3, 1], [0, 2]])
    expect(t.roots.map((r) => r.step.id)).toEqual([1, 6])
    expect([t.columns, t.rows]).toEqual([4, 3])
  })
  it('a step whose origin is not in the day starts its own path; a very long path does not overflow the stack', () => {
    expect(buildTrail([step(7, 3)]).roots.map((r) => r.step.id)).toEqual([7])
    const long = Array.from({ length: 20_000 }, (_, i) => step(i + 1, i === 0 ? null : i))
    const t = buildTrail(long)
    expect([t.columns, t.rows]).toEqual([20_000, 1])
    expect(buildTrail([])).toEqual({ roots: [], nodes: [], columns: 0, rows: 0 })
  })
  it('days are local dates', () => {
    const at = new Date(2026, 11, 11, 23, 59).getTime()
    expect(trailDayOf(at)).toBe('2026-12-11')
    const [start, end] = trailDayRange('2026-12-11')!
    expect(start <= at && at < end).toBe(true)
    expect(new Date(end).getDate()).toBe(12)
    expect(trailDayRange('yesterday')).toBeNull()
    expect(sanitizeTrailSaved({ '2026-12-11': ' Kerr ', nope: 'x', '2026-12-10': '' })).toEqual({ '2026-12-11': 'Kerr' })
  })
})
