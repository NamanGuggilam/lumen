import type { ID, SplitLayout } from '../../shared/model'
import type { Rect } from '../../shared/ipc'

/** Pane count limits (model contract: 2–4 tabs). */
export const MIN_PANES = 2
export const MAX_PANES = 4
/** Fraction of the page area (each side) that counts as a drag-to-edge drop zone. */
export const EDGE_FRACTION = 0.2
export const DEFAULT_GAP = 8
export const DEFAULT_MIN_PANE = 320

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
 * Rule: when the window is too narrow, only the FIRST k panes (leftmost) are shown;
 * the rest keep their place in the layout and reappear when the window widens.
 */
export function visiblePaneCount(width: number, n: number, gap = DEFAULT_GAP, minPane = DEFAULT_MIN_PANE): number {
  const fit = Math.floor((width + gap) / (minPane + gap))
  return Math.max(1, Math.min(n, fit))
}

/**
 * Side-by-side rects, one per visible pane (length = visiblePaneCount), left to right.
 * Widths follow `sizes` (renormalised over the visible panes) after subtracting the gaps;
 * rounding drift is absorbed by the last pane so panes tile exactly with `gap` between them.
 */
export function paneRects(content: Rect, split: SplitLayout, gap = DEFAULT_GAP, minPane = DEFAULT_MIN_PANE): Rect[] {
  const n = split.tabIds.length
  if (n === 0) return []
  const k = visiblePaneCount(content.width, n, gap, minPane)
  const sizes = normalise(
    split.sizes.length === n ? split.sizes.slice(0, k) : Array.from({ length: k }, () => 1),
  )
  const avail = Math.max(0, content.width - gap * (k - 1))
  const rects: Rect[] = []
  let x = content.x
  let used = 0
  let acc = 0
  for (let i = 0; i < k; i++) {
    acc += sizes[i]!
    const end = i === k - 1 ? avail : Math.round(acc * avail)
    const width = end - used
    rects.push({ x, y: content.y, width, height: content.height })
    x += width + gap
    used = end
  }
  return rects
}

/**
 * Drag gutter `gutterIndex` (between pane i and i+1) by `deltaPx`. Only those two panes change;
 * each stays >= minPane (or half of their combined width if even that cannot be honoured).
 */
export function resize(
  split: SplitLayout,
  gutterIndex: number,
  deltaPx: number,
  contentWidth: number,
  gap = DEFAULT_GAP,
  minPane = DEFAULT_MIN_PANE,
): SplitLayout {
  const n = split.tabIds.length
  if (gutterIndex < 0 || gutterIndex >= n - 1 || split.sizes.length !== n) return split
  const avail = Math.max(1, contentWidth - gap * (n - 1))
  const sizes = normalise(split.sizes)
  const a = sizes[gutterIndex]!
  const pair = a + sizes[gutterIndex + 1]!
  const minFrac = Math.min(minPane / avail, pair / 2)
  const wanted = a + deltaPx / avail
  const left = Math.min(pair - minFrac, Math.max(minFrac, wanted))
  const next = sizes.slice()
  next[gutterIndex] = left
  next[gutterIndex + 1] = pair - left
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
