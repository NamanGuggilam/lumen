/** Firefox-style frecency. Pure; see PLAN.md §3. */

const DAY_MS = 24 * 60 * 60 * 1000

/** Max recent visits sampled for the score. */
export const FRECENCY_SAMPLE_SIZE = 10

/** [max age in days, weight]; anything older gets FRECENCY_OLD_WEIGHT. */
export const FRECENCY_BUCKETS: readonly (readonly [number, number])[] = [
  [4, 100],
  [14, 70],
  [31, 50],
  [90, 30],
]
export const FRECENCY_OLD_WEIGHT = 10
export const FRECENCY_TYPED_MULTIPLIER = 2

export function visitWeight(ageMs: number): number {
  const days = Math.max(0, ageMs) / DAY_MS
  for (const [maxDays, weight] of FRECENCY_BUCKETS) if (days <= maxDays) return weight
  return FRECENCY_OLD_WEIGHT
}

/**
 * Sum of bucket weight (x2 if typed) over the most recent 10 visits, scaled by
 * totalVisitCount / sampleCount. `totalVisitCount` defaults to visits.length;
 * pass the stored visit_count when only a sample of visits is available.
 */
export function frecencyScore(
  visits: { at: number; typed: boolean }[],
  now: number,
  totalVisitCount: number = visits.length,
): number {
  if (visits.length === 0) return 0
  const sample = [...visits].sort((a, b) => b.at - a.at).slice(0, FRECENCY_SAMPLE_SIZE)
  let sum = 0
  for (const v of sample) sum += visitWeight(now - v.at) * (v.typed ? FRECENCY_TYPED_MULTIPLIER : 1)
  const total = Math.max(totalVisitCount, sample.length)
  return Math.ceil((total * sum) / sample.length)
}
