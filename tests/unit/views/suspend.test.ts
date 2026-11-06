import { describe, expect, it } from 'vitest'
import { selectTabsToSuspend } from '../../../src/main/views/suspend'

const MIN = 60_000
const now = 100 * MIN
const base = () => ({
  liveIds: ['a', 'b', 'c', 'd', 'e', 'f'],
  shownIds: [] as string[],
  lastShownAt: new Map<string, number>(['a', 'b', 'c', 'd', 'e', 'f'].map((i) => [i, 0])),
  now,
  afterMin: 30 as number | null,
  exempt: { locked: new Set<string>(), audible: new Set<string>(), panelIds: new Set<string>() },
})

describe('selectTabsToSuspend', () => {
  it('selects idle tabs only', () => {
    const i = base()
    i.lastShownAt.set('b', 80 * MIN)
    expect(selectTabsToSuspend(i)).toEqual(['a', 'c', 'd', 'e', 'f'])
  })
  it('boundary: exactly afterMin is not yet idle', () => {
    const i = base()
    i.lastShownAt.set('a', 70 * MIN)
    expect(selectTabsToSuspend(i)).not.toContain('a')
  })
  it('exempts locked, audible, panel and shown (incl. split panes)', () => {
    const i = base()
    i.exempt.locked.add('a')
    i.exempt.audible.add('b')
    i.exempt.panelIds.add('c')
    i.shownIds = ['d', 'e']
    expect(selectTabsToSuspend(i)).toEqual(['f'])
  })
  it('treats unknown lastShownAt as idle', () => {
    const i = base()
    i.lastShownAt.clear()
    expect(selectTabsToSuspend(i)).toHaveLength(6)
  })
  it('null afterMin disables suspension', () => {
    const i = base()
    i.afterMin = null
    expect(selectTabsToSuspend(i)).toEqual([])
  })
})
