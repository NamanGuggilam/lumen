import { describe, expect, it } from 'vitest'
import type { PaletteItem, PaletteResults, PaletteSection } from '../../../src/shared/palette'
import {
  PAGE_STEP,
  flattenResults,
  highlightSegments,
  initNav,
  navReduce,
  reconcileNav,
  sectionStarts,
  shortcutKeys,
} from '../../../src/renderer/src/overlay/palette/nav'

const it_ = (key: string, section: PaletteItem['section']): PaletteItem => ({
  key,
  section,
  title: key,
  score: 1,
  action: { kind: 'open', url: `https://${key}` },
})
const res = (query: string, top: boolean, spec: Partial<Record<PaletteSection, number>>): PaletteResults => ({
  query,
  top: top ? it_('top', 'top') : null,
  sections: (Object.entries(spec) as [PaletteSection, number][]).map(([section, n]) => ({
    section,
    items: Array.from({ length: n }, (_, i) => it_(`${section}${i}`, section)),
  })),
})

describe('palette navigation', () => {
  const rows = flattenResults(res('q', true, { tabs: 2, history: 2, actions: 1 }))
  const ids = rows.map((r) => r.id)

  it('flattens top first then sections in order', () => {
    expect(ids).toEqual(['top:top', 'tabs:tabs0', 'tabs:tabs1', 'history:history0', 'history:history1', 'actions:actions0'])
    expect(sectionStarts(rows)).toEqual([0, 1, 3, 5])
  })

  it('starts on the top row (or first row when no top)', () => {
    expect(initNav(rows, 'q').selectedId).toBe('top:top')
    expect(initNav(flattenResults(res('', false, { tabs: 2 })), '').selectedId).toBe('tabs:tabs0')
    expect(initNav([], 'x').selectedId).toBeNull()
  })

  it('moves and wraps', () => {
    let s = initNav(rows, 'q')
    s = navReduce(s, { type: 'prev' }, rows)
    expect(s.selectedId).toBe('actions:actions0')
    s = navReduce(s, { type: 'next' }, rows)
    expect(s.selectedId).toBe('top:top')
    s = navReduce(s, { type: 'next' }, rows)
    expect(s.selectedId).toBe('tabs:tabs0')
  })

  it('home/end and paging clamp', () => {
    let s = initNav(rows, 'q')
    s = navReduce(s, { type: 'last' }, rows)
    expect(s.selectedId).toBe(ids[5])
    s = navReduce(s, { type: 'pageDown' }, rows)
    expect(s.selectedId).toBe(ids[5])
    s = navReduce(s, { type: 'pageUp' }, rows)
    expect(s.selectedId).toBe(ids[Math.max(0, 5 - PAGE_STEP)])
    s = navReduce(s, { type: 'first' }, rows)
    expect(s.selectedId).toBe(ids[0])
  })

  it('jumps between sections with wrap', () => {
    let s = navReduce(initNav(rows, 'q'), { type: 'select', id: 'tabs:tabs1' }, rows)
    s = navReduce(s, { type: 'nextSection' }, rows)
    expect(s.selectedId).toBe('history:history0')
    s = navReduce(s, { type: 'nextSection' }, rows)
    s = navReduce(s, { type: 'nextSection' }, rows)
    expect(s.selectedId).toBe('top:top')
    s = navReduce(s, { type: 'prevSection' }, rows)
    expect(s.selectedId).toBe('actions:actions0')
  })

  it('section jump is a no-op with one group', () => {
    const one = flattenResults(res('', false, { tabs: 3 }))
    const s = initNav(one, '')
    expect(navReduce(s, { type: 'nextSection' }, one)).toBe(s)
  })

  it('resets to the top row when the query changes', () => {
    const moved = navReduce(initNav(rows, 'q'), { type: 'select', id: 'history:history1' }, rows)
    const next = reconcileNav(moved, rows, 'qu')
    expect(next.selectedId).toBe('top:top')
    expect(next.query).toBe('qu')
  })

  it('keeps selection (same state object) when suggestions append', () => {
    const moved = navReduce(initNav(rows, 'q'), { type: 'select', id: 'history:history1' }, rows)
    const more = flattenResults(res('q', true, { tabs: 2, history: 2, actions: 1, suggestions: 4 }))
    expect(reconcileNav(moved, more, 'q')).toBe(moved)
    // also when a section above grows after the selection
    const grown = flattenResults(res('q', true, { tabs: 3, history: 2, actions: 1, suggestions: 4 }))
    expect(reconcileNav(moved, grown, 'q').selectedId).toBe('history:history1')
  })

  it('falls back to the first row when the selected row disappears', () => {
    const moved = navReduce(initNav(rows, 'q'), { type: 'select', id: 'actions:actions0' }, rows)
    const fewer = flattenResults(res('q', true, { tabs: 1 }))
    expect(reconcileNav(moved, fewer, 'q').selectedId).toBe('top:top')
  })

  it('ignores selecting unknown ids and handles empty rows', () => {
    const s = initNav(rows, 'q')
    expect(navReduce(s, { type: 'select', id: 'nope' }, rows)).toBe(s)
    expect(navReduce(s, { type: 'next' }, []).selectedId).toBeNull()
  })
})

describe('highlightSegments', () => {
  it('returns one plain segment without ranges', () => {
    expect(highlightSegments('Hello')).toEqual([{ text: 'Hello', match: false }])
    expect(highlightSegments('Hello', [])).toEqual([{ text: 'Hello', match: false }])
    expect(highlightSegments('')).toEqual([])
  })
  it('splits into plain and matched', () => {
    expect(highlightSegments('Kerr metric', [[0, 4]])).toEqual([
      { text: 'Kerr', match: true },
      { text: ' metric', match: false },
    ])
    expect(highlightSegments('abcdef', [[1, 2], [4, 6]]).map((s) => s.text)).toEqual(['a', 'b', 'cd', 'ef'])
  })
  it('sorts, merges overlapping and adjacent ranges', () => {
    expect(highlightSegments('abcdef', [[3, 5], [0, 2], [1, 3]])).toEqual([{ text: 'abcde', match: true }, { text: 'f', match: false }])
  })
  it('clamps out-of-bounds and drops empty/inverted ranges', () => {
    expect(highlightSegments('abc', [[2, 99], [-5, 0], [2, 2], [3, 1]])).toEqual([
      { text: 'ab', match: false },
      { text: 'c', match: true },
    ])
  })
})

describe('shortcutKeys', () => {
  it('formats mac glyphs in canonical modifier order', () => {
    expect(shortcutKeys('CmdOrCtrl+Shift+T', true)).toEqual(['⇧', '⌘', 'T'])
    expect(shortcutKeys('Alt+CmdOrCtrl+Down', true)).toEqual(['⌥', '⌘', '↓'])
    expect(shortcutKeys('CmdOrCtrl+,', true)).toEqual(['⌘', ','])
    expect(shortcutKeys('Shift+CmdOrCtrl+=', true)).toEqual(['⇧', '⌘', '='])
  })
  it('formats other platforms as words', () => {
    expect(shortcutKeys('CmdOrCtrl+Shift+T', false)).toEqual(['Ctrl', 'Shift', 'T'])
    expect(shortcutKeys('Ctrl+Tab', false)).toEqual(['Ctrl', 'Tab'])
  })
  it('handles a literal plus key', () => {
    expect(shortcutKeys('CmdOrCtrl++', true)).toEqual(['⌘', '+'])
  })
})
