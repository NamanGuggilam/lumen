import { describe, expect, it } from 'vitest'
import type { PaletteIndex } from '../../../src/shared/palette'
import { prepareIndex, rankPalette, SHORT_QUERY_HISTORY } from '../../../src/shared/paletteRank'

const index = (n: number): PaletteIndex => ({
  version: 1,
  activeSpaceId: 's',
  spaces: [{ id: 's', name: 'S', color: '#888888' }],
  tabs: [],
  // Deliberately unsorted: the most-visited page is last in the input.
  history: Array.from({ length: n }, (_, i) => ({
    url: `https://site${i}.example.com/`,
    title: i === 5 ? 'zz needle low-traffic page' : `zz page ${i}`,
    frecency: i === n - 1 ? 1e9 : i,
    lastVisitAt: i,
    visitCount: 1,
  })),
  archived: [],
  actions: [],
  engineName: 'Google',
  searchTemplate: 'https://www.google.com/search?q=%s',
})

describe('short queries', () => {
  it('scan only the most-used history (sorted by frecency regardless of input order)', () => {
    const prep = prepareIndex(index(SHORT_QUERY_HISTORY * 3))
    const r = rankPalette(prep, 'zz', { maxPerSection: 5 })
    const hist = r.sections.find((s) => s.section === 'history')!.items
    expect(hist[0]!.title).toBe(`zz page ${SHORT_QUERY_HISTORY * 3 - 1}`) // the 1e9-frecency page wins
    // every result comes from the top SHORT_QUERY_HISTORY by frecency
    for (const it of hist) expect(Number(it.title.split(' ').pop())).toBeGreaterThanOrEqual(SHORT_QUERY_HISTORY * 2 - 1)
  })
  it('longer queries still search all history', () => {
    const prep = prepareIndex(index(SHORT_QUERY_HISTORY * 3))
    // Row 5 has near-zero frecency, far outside the top SHORT_QUERY_HISTORY — still found by a longer query.
    const r = rankPalette(prep, 'needle', { maxPerSection: 5 })
    expect(r.sections.find((s) => s.section === 'history')!.items[0]!.title).toBe('zz needle low-traffic page')
  })
})
