/**
 * Pure logic behind the ⌘T palette UI: flattening results into navigable rows, the keyboard
 * selection reducer, title-highlight segmentation and shortcut keycap formatting.
 * No React, no DOM — unit-tested in tests/unit/palette-ui.
 *
 * Selection is tracked by row id (`group:key`), never by index, so results that append (web
 * suggestions arriving late) cannot move it.
 */
import type { PaletteItem, PaletteResults, PaletteSection } from '../../../../shared/palette'

export type RowGroup = PaletteSection | 'top'

export interface NavRow {
  /** Stable id: `${group}:${item.key}`. */
  id: string
  group: RowGroup
  item: PaletteItem
}

/** Rows moved by PageUp / PageDown. */
export const PAGE_STEP = 6

export function flattenResults(results: PaletteResults): NavRow[] {
  const rows: NavRow[] = []
  if (results.top) rows.push({ id: `top:${results.top.key}`, group: 'top', item: results.top })
  for (const s of results.sections) {
    for (const item of s.items) rows.push({ id: `${s.section}:${item.key}`, group: s.section, item })
  }
  return rows
}

// ── selection ────────────────────────────────────────────────────────────────

export interface NavState {
  /** The query the selection belongs to; a different query resets to the top row. */
  query: string
  selectedId: string | null
}

export type NavAction =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'first' }
  | { type: 'last' }
  | { type: 'pageDown' }
  | { type: 'pageUp' }
  | { type: 'nextSection' }
  | { type: 'prevSection' }
  | { type: 'select'; id: string }

export function initNav(rows: NavRow[], query: string, preferId?: string): NavState {
  const id = preferId && rows.some((r) => r.id === preferId) ? preferId : (rows[0]?.id ?? null)
  return { query, selectedId: id }
}

/**
 * Bring a stored selection in line with the latest rows/query. Same query and the row still
 * exists → the very same state object (appending suggestions never moves selection).
 */
export function reconcileNav(state: NavState, rows: NavRow[], query: string): NavState {
  if (state.query !== query) return initNav(rows, query)
  if (state.selectedId !== null && rows.some((r) => r.id === state.selectedId)) return state
  return initNav(rows, query)
}

export function navReduce(state: NavState, action: NavAction, rows: NavRow[]): NavState {
  if (rows.length === 0) return state.selectedId === null ? state : { ...state, selectedId: null }
  if (action.type === 'select') {
    return rows.some((r) => r.id === action.id) && action.id !== state.selectedId ? { ...state, selectedId: action.id } : state
  }
  const cur = Math.max(
    0,
    rows.findIndex((r) => r.id === state.selectedId),
  )
  const n = rows.length
  let next = cur
  switch (action.type) {
    case 'next':
      next = (cur + 1) % n
      break
    case 'prev':
      next = (cur - 1 + n) % n
      break
    case 'first':
      next = 0
      break
    case 'last':
      next = n - 1
      break
    case 'pageDown':
      next = Math.min(n - 1, cur + PAGE_STEP)
      break
    case 'pageUp':
      next = Math.max(0, cur - PAGE_STEP)
      break
    case 'nextSection':
    case 'prevSection': {
      const starts = sectionStarts(rows)
      if (starts.length < 2) break
      let g = 0
      for (let i = 0; i < starts.length; i++) if (starts[i]! <= cur) g = i
      const ng = action.type === 'nextSection' ? (g + 1) % starts.length : (g - 1 + starts.length) % starts.length
      next = starts[ng]!
      break
    }
  }
  const id = rows[next]!.id
  return id === state.selectedId ? state : { ...state, selectedId: id }
}

/** Index of the first row of each group, in order. */
export function sectionStarts(rows: NavRow[]): number[] {
  const out: number[] = []
  rows.forEach((r, i) => {
    if (i === 0 || rows[i - 1]!.group !== r.group) out.push(i)
  })
  return out
}

// ── highlight ────────────────────────────────────────────────────────────────

export interface Segment {
  text: string
  match: boolean
}

/** Split `title` into alternating plain / matched segments. Ranges are [start, endExclusive); bad ones are ignored. */
export function highlightSegments(title: string, ranges?: readonly (readonly [number, number])[]): Segment[] {
  if (!title) return []
  if (!ranges || ranges.length === 0) return [{ text: title, match: false }]
  const clean = ranges
    .map(([a, b]) => [Math.max(0, Math.min(a, title.length)), Math.max(0, Math.min(b, title.length))] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const merged: [number, number][] = []
  for (const r of clean) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  const out: Segment[] = []
  let at = 0
  for (const [a, b] of merged) {
    if (a > at) out.push({ text: title.slice(at, a), match: false })
    out.push({ text: title.slice(a, b), match: true })
    at = b
  }
  if (at < title.length) out.push({ text: title.slice(at), match: false })
  return out
}

// ── shortcut keycaps ─────────────────────────────────────────────────────────

const MAC_MODS: Record<string, { glyph: string; order: number }> = {
  ctrl: { glyph: '⌃', order: 0 },
  control: { glyph: '⌃', order: 0 },
  alt: { glyph: '⌥', order: 1 },
  option: { glyph: '⌥', order: 1 },
  shift: { glyph: '⇧', order: 2 },
  cmd: { glyph: '⌘', order: 3 },
  command: { glyph: '⌘', order: 3 },
  cmdorctrl: { glyph: '⌘', order: 3 },
  commandorcontrol: { glyph: '⌘', order: 3 },
  meta: { glyph: '⌘', order: 3 },
  super: { glyph: '⌘', order: 3 },
}
const OTHER_MODS: Record<string, string> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmdorctrl: 'Ctrl',
  commandorcontrol: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  cmd: 'Win',
  command: 'Win',
  meta: 'Win',
  super: 'Win',
}
const KEY_GLYPHS: Record<string, string> = {
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  enter: '↵',
  return: '↵',
  esc: 'Esc',
  escape: 'Esc',
  plus: '+',
  space: 'Space',
}

/** "CmdOrCtrl+Shift+T" → ['⇧', '⌘', 'T'] (mac) or ['Ctrl', 'Shift', 'T']. One keycap per entry. */
export function shortcutKeys(accelerator: string, mac: boolean): string[] {
  const tokens = accelerator.endsWith('++') ? [...accelerator.slice(0, -2).split('+'), '+'] : accelerator.split('+')
  const mods: { text: string; order: number }[] = []
  const keys: string[] = []
  tokens.forEach((raw, i) => {
    const t = raw.trim()
    if (!t) return
    const lower = t.toLowerCase()
    const isKeyPosition = i === tokens.length - 1
    const mod = isKeyPosition ? undefined : mac ? MAC_MODS[lower] : OTHER_MODS[lower]
    if (mod) {
      mods.push(typeof mod === 'string' ? { text: mod, order: mods.length } : { text: mod.glyph, order: mod.order })
      return
    }
    if (lower === 'tab') keys.push(mac ? '⇥' : 'Tab')
    else if (lower === 'backspace') keys.push(mac ? '⌫' : 'Backspace')
    else if (lower === 'delete') keys.push(mac ? '⌦' : 'Del')
    else keys.push(KEY_GLYPHS[lower] ?? (t.length === 1 ? t.toUpperCase() : t))
  })
  if (mac) mods.sort((a, b) => a.order - b.order)
  return [...mods.map((m) => m.text), ...keys]
}
