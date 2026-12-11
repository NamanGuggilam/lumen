/**
 * The trail: which page led to which. Every page you land on is a step; a step remembers the step it came from
 * (the page before it in the same tab, or the page whose link opened it in a new tab). Drawn as a branching map on
 * lumen://trail. Pure helpers; main records the steps in SQLite (never for Incognito Spaces).
 */
export interface TrailStep {
  id: number
  tabId: string
  spaceId: string
  url: string
  title: string
  /** Epoch ms you landed on it. */
  at: number
  /** The step it came from, or null when you started it yourself (typed, a bookmark, a restored tab). */
  fromId: number | null
  /** 'link': went there in the same tab. 'tab': opened in a new tab from `fromId`. 'start': no origin. */
  via: 'link' | 'tab' | 'start'
}

export interface TrailDay {
  /** Local date, YYYY-MM-DD. */
  day: string
  steps: number
  /** Name it was saved under (a saved day is kept past the retention time). */
  name?: string
}

export interface TrailNode {
  step: TrailStep
  children: TrailNode[]
  /** Column: how many steps from the start of its path. */
  depth: number
  /** Row: paths are stacked; a page keeps the row of the first page it led to, so a straight path stays level. */
  row: number
}

export const TRAIL_SAVED_KEY = 'trailSaved'
export const MAX_TRAIL_NAME = 60

/** Local YYYY-MM-DD of an epoch ms. */
export function trailDayOf(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** [start, end) epoch ms of a local YYYY-MM-DD, or null when it is not a date. */
export function trailDayRange(day: string): [number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return null
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (Number.isNaN(start.getTime())) return null
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
  return [start.getTime(), end.getTime()]
}

/**
 * Where a new step comes from: the tab's own last step (a link followed in the same tab), else the opener tab's
 * last step (a link opened in a new tab), else nowhere.
 */
export function trailOrigin(own: number | undefined, opener: number | undefined): Pick<TrailStep, 'fromId' | 'via'> {
  if (own !== undefined) return { fromId: own, via: 'link' }
  if (opener !== undefined) return { fromId: opener, via: 'tab' }
  return { fromId: null, via: 'start' }
}

/**
 * Lay the steps out as a forest, oldest path first. A step whose origin is not among `steps` (it was on another
 * day, or was deleted) starts a path of its own.
 */
export function buildTrail(steps: readonly TrailStep[]): { roots: TrailNode[]; nodes: TrailNode[]; columns: number; rows: number } {
  const sorted = [...steps].sort((a, b) => a.at - b.at || a.id - b.id)
  const byId = new Map<number, TrailNode>()
  for (const step of sorted) byId.set(step.id, { step, children: [], depth: 0, row: 0 })
  const roots: TrailNode[] = []
  for (const step of sorted) {
    const node = byId.get(step.id)!
    const parent = step.fromId !== null ? byId.get(step.fromId) : undefined
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  let rows = 0
  let columns = 0
  // Iterative (a long path is thousands of steps deep): children in order, a leaf takes the next free row.
  const place = (root: TrailNode) => {
    const stack: { node: TrailNode; next: number }[] = [{ node: root, next: 0 }]
    root.depth = 0
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const { node } = top
      if (top.next === 0) columns = Math.max(columns, node.depth + 1)
      if (top.next < node.children.length) {
        const child = node.children[top.next++]!
        child.depth = node.depth + 1
        stack.push({ node: child, next: 0 })
        continue
      }
      node.row = node.children.length ? node.children[0]!.row : rows++
      stack.pop()
    }
  }
  for (const r of roots) place(r)
  return { roots, nodes: [...byId.values()], columns, rows }
}

/** Saved day names from kv, junk dropped. */
export function sanitizeTrailSaved(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [day, name] of Object.entries(raw as Record<string, unknown>)) if (trailDayRange(day) && typeof name === 'string' && name.trim()) out[day] = name.trim().slice(0, MAX_TRAIL_NAME)
  return out
}
