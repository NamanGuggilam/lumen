import type { ID, SplitLayout } from '../../shared/model'
import type { Rect } from '../../shared/ipc'

/** Pane count limits (model contract: 2–8 tabs; more than fit in one row wrap into two rows). */
export const MIN_PANES = 2
export const MAX_PANES = 8
/** Fraction of the page area (each side) that counts as a drag-to-edge drop zone. */
export const EDGE_FRACTION = 0.2
export const DEFAULT_GAP = 8
export const DEFAULT_MIN_PANE = 280
/** Shortest a pane may be when the split wraps into two rows. */
export const DEFAULT_MIN_PANE_HEIGHT = 200

const EPS = 1e-9

function normalise(sizes: number[]): number[] {
  const clean = sizes.map((s) => (Number.isFinite(s) && s > 0 ? s : 0))
  const sum = clean.reduce((a, b) => a + b, 0)
  if (sum <= EPS) return clean.map(() => 1 / clean.length)
  return clean.map((s) => s / sum)
}

/**
 * How many panes fit side by side: the largest k <= n with
 * k * minPane + (k - 1) * gap <= width, never below 1.
 */
export function visiblePaneCount(width: number, n: number, gap = DEFAULT_GAP, minPane = DEFAULT_MIN_PANE): number {
  const fit = Math.floor((width + gap) / (minPane + gap))
  return Math.max(1, Math.min(n, fit))
}

/**
 * Row membership. Two panes sit side by side. From three panes on they form boxes in two rows, the top one holding
 * ceil(n/2): three = two on top and the third across the bottom, four = a 2 x 2 grid, five = 3 + 2, and so on.
 * A window too short for two rows keeps one row. Returns the tab index ranges.
 */
export function gridRows(
  content: Rect,
  n: number,
  gap = DEFAULT_GAP,
  minPane = DEFAULT_MIN_PANE,
  minHeight = DEFAULT_MIN_PANE_HEIGHT,
): { start: number; count: number }[] {
  if (n <= 0) return []
  void minPane // (width no longer decides the rows: a narrow row shows its first panes, see placePanes)
  const tallEnough = content.height >= 2 * minHeight + gap
  if (n < 3 || !tallEnough) return [{ start: 0, count: n }]
  const top = Math.ceil(n / 2)
  return [
    { start: 0, count: top },
    { start: top, count: n - top },
  ]
}

export interface PanePlacement {
  /** Index into split.tabIds. */
  index: number
  row: number
  rect: Rect
}

/** Lay one row of panes out left to right; widths follow `sizes` (renormalised), drift absorbed by the last. */
function rowRects(x0: number, y: number, width: number, height: number, sizes: number[], gap: number): Rect[] {
  const k = sizes.length
  const share = normalise(sizes)
  const avail = Math.max(0, width - gap * (k - 1))
  const rects: Rect[] = []
  let x = x0
  let used = 0
  let acc = 0
  for (let i = 0; i < k; i++) {
    acc += share[i]!
    const end = i === k - 1 ? avail : Math.round(acc * avail)
    const w = end - used
    rects.push({ x, y, width: w, height })
    x += w + gap
    used = end
  }
  return rects
}

/**
 * Where each visible pane goes (window coordinates). Each row tiles the content width exactly with `gap`
 * between panes; two rows split the height by `split.rowSize` (top-row fraction, default 0.5).
 * Rule: when a row is too narrow, only its FIRST k panes are shown; the rest keep their place in the
 * layout and reappear when the window widens.
 */
export function placePanes(
  content: Rect,
  split: SplitLayout,
  gap = DEFAULT_GAP,
  minPane = DEFAULT_MIN_PANE,
  minHeight = DEFAULT_MIN_PANE_HEIGHT,
): PanePlacement[] {
  const n = split.tabIds.length
  if (n === 0) return []
  const sizes = split.sizes.length === n ? split.sizes : split.tabIds.map(() => 1)
  const rows = gridRows(content, n, gap, minPane, minHeight)
  const heights: number[] = []
  if (rows.length === 1) heights.push(content.height)
  else {
    const avail = Math.max(0, content.height - gap)
    const frac = clampRowSize(split.rowSize, avail, minHeight)
    const top = Math.round(frac * avail)
    heights.push(top, avail - top)
  }
  const out: PanePlacement[] = []
  let y = content.y
  rows.forEach((row, r) => {
    const k = visiblePaneCount(content.width, row.count, gap, minPane)
    const rects = rowRects(content.x, y, content.width, heights[r]!, sizes.slice(row.start, row.start + k), gap)
    rects.forEach((rect, i) => out.push({ index: row.start + i, row: r, rect }))
    y += heights[r]! + gap
  })
  return out
}

function clampRowSize(rowSize: number | undefined, availHeight: number, minHeight: number): number {
  const f = rowSize !== undefined && Number.isFinite(rowSize) ? rowSize : 0.5
  const min = Math.min(0.5, minHeight / Math.max(1, availHeight))
  return Math.min(1 - min, Math.max(min, f))
}

/** Rects of the visible panes in placement order (row by row, left to right). */
export function paneRects(content: Rect, split: SplitLayout, gap = DEFAULT_GAP, minPane = DEFAULT_MIN_PANE): Rect[] {
  return placePanes(content, split, gap, minPane).map((p) => p.rect)
}

/** Drag the gutter between the two rows by `deltaPx` (down is positive). */
export function resizeRows(
  split: SplitLayout,
  deltaPx: number,
  contentHeight: number,
  gap = DEFAULT_GAP,
  minHeight = DEFAULT_MIN_PANE_HEIGHT,
): SplitLayout {
  const avail = Math.max(1, contentHeight - gap)
  const cur = clampRowSize(split.rowSize, avail, minHeight)
  return { ...split, rowSize: clampRowSize(cur + deltaPx / avail, avail, minHeight) }
}

/**
 * Drag gutter `gutterIndex` (between tab i and i+1, which must share a row) by `deltaPx`. Only those two
 * panes change; each stays >= minPane (or half of their combined width if even that cannot be honoured).
 * `row` is the row holding the pair (from `gridRows`); default: everything in one row.
 */
export function resize(
  split: SplitLayout,
  gutterIndex: number,
  deltaPx: number,
  contentWidth: number,
  gap = DEFAULT_GAP,
  minPane = DEFAULT_MIN_PANE,
  row: { start: number; count: number } = { start: 0, count: split.tabIds.length },
): SplitLayout {
  const n = split.tabIds.length
  const end = row.start + row.count
  if (gutterIndex < row.start || gutterIndex >= end - 1 || end > n || split.sizes.length !== n) return split
  const avail = Math.max(1, contentWidth - gap * (row.count - 1))
  const rowSizes = normalise(split.sizes.slice(row.start, end))
  const i = gutterIndex - row.start
  const a = rowSizes[i]!
  const pair = a + rowSizes[i + 1]!
  const minFrac = Math.min(minPane / avail, pair / 2)
  const wanted = a + deltaPx / avail
  const left = Math.min(pair - minFrac, Math.max(minFrac, wanted))
  rowSizes[i] = left
  rowSizes[i + 1] = pair - left
  const next = split.sizes.slice()
  rowSizes.forEach((v, k) => (next[row.start + k] = v))
  return { ...split, sizes: next }
}

/** Swap two panes' positions (tab ids and their sizes move together, so widths follow the tab). */
export function swap(split: SplitLayout, a: ID, b: ID): SplitLayout {
  const i = split.tabIds.indexOf(a)
  const j = split.tabIds.indexOf(b)
  if (i < 0 || j < 0 || i === j) return split
  const tabIds = split.tabIds.slice()
  const sizes = split.sizes.slice()
  ;[tabIds[i], tabIds[j]] = [tabIds[j]!, tabIds[i]!]
  if (sizes.length === tabIds.length) [sizes[i], sizes[j]] = [sizes[j]!, sizes[i]!]
  return { ...split, tabIds, sizes }
}

/**
 * Add `tabId` on the left or right edge. With `split === null` this STARTS a layout containing
 * just that tab (sizes [1]); it is not a valid 2-pane split until a second tab is added, so
 * callers do `addPane(addPane(null, anchor, 'left', s), dragged, 'right', s)`.
 * A tab already in the split is moved to the requested edge. At MAX_PANES the split is returned unchanged.
 */
export function addPane(split: SplitLayout | null, tabId: ID, at: 'left' | 'right', spaceId: ID): SplitLayout {
  if (!split) return { spaceId, tabIds: [tabId], sizes: [1] }
  const base = split.tabIds.includes(tabId) ? removeFromLayout(split, tabId) : split
  if (base.tabIds.length >= MAX_PANES) return split
  const n = base.tabIds.length
  const share = 1 / (n + 1)
  const scaled = normalise(base.sizes.length === n ? base.sizes : base.tabIds.map(() => 1)).map((s) => s * (1 - share))
  return at === 'left'
    ? { ...base, tabIds: [tabId, ...base.tabIds], sizes: [share, ...scaled] }
    : { ...base, tabIds: [...base.tabIds, tabId], sizes: [...scaled, share] }
}

function removeFromLayout(split: SplitLayout, tabId: ID): SplitLayout {
  const i = split.tabIds.indexOf(tabId)
  if (i < 0) return split
  const tabIds = split.tabIds.filter((_, k) => k !== i)
  const sizes = normalise(split.sizes.filter((_, k) => k !== i))
  return { ...split, tabIds, sizes: tabIds.length ? sizes : [] }
}

/** Remove a pane; its space goes proportionally to the others. Null when fewer than 2 panes remain. */
export function removePane(split: SplitLayout, tabId: ID): SplitLayout | null {
  if (!split.tabIds.includes(tabId)) return split
  const next = removeFromLayout(split, tabId)
  return next.tabIds.length < MIN_PANES ? null : next
}

/** Drop tabs that no longer exist (and duplicates / extras past MAX_PANES), renormalise; null if < 2 remain. */
export function sanitize(split: SplitLayout, existingTabIds: Iterable<ID>): SplitLayout | null {
  const exists = existingTabIds instanceof Set ? (existingTabIds as Set<ID>) : new Set(existingTabIds)
  const sizesOk = split.sizes.length === split.tabIds.length
  const seen = new Set<ID>()
  const tabIds: ID[] = []
  const sizes: number[] = []
  split.tabIds.forEach((id, i) => {
    if (!exists.has(id) || seen.has(id) || tabIds.length >= MAX_PANES) return
    seen.add(id)
    tabIds.push(id)
    sizes.push(sizesOk ? split.sizes[i]! : 1)
  })
  if (tabIds.length < MIN_PANES) return null
  return { ...split, tabIds, sizes: normalise(sizes) }
}

/** Drag-to-edge: left/right outer EDGE_FRACTION of the page area, else null (also null outside it). */
export function edgeDropTarget(
  point: { x: number; y: number },
  contentRect: Rect,
  edgeFraction = EDGE_FRACTION,
): 'left' | 'right' | null {
  const { x, y, width, height } = contentRect
  if (point.x < x || point.x > x + width || point.y < y || point.y > y + height) return null
  const edge = width * edgeFraction
  if (point.x <= x + edge) return 'left'
  if (point.x >= x + width - edge) return 'right'
  return null
}
