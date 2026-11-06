/** Pure instant search across registry entries. */
import { CATEGORIES, type CategoryId, type Entry } from './registry'

export interface SearchGroup {
  category: CategoryId
  entries: Entry[]
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

function haystack(e: Entry): string {
  const cat = CATEGORIES.find((c) => c.id === e.category)?.label ?? ''
  return norm([e.label, e.description, cat, ...e.keywords].join(' '))
}

/** Every whitespace-separated token must appear (prefix or substring) somewhere. Empty query = all. */
export function matchesQuery(e: Entry, query: string): boolean {
  const tokens = norm(query).split(/\s+/).filter(Boolean)
  if (!tokens.length) return true
  const h = haystack(e)
  return tokens.every((t) => h.includes(t))
}

export function searchEntries(entries: readonly Entry[], query: string): SearchGroup[] {
  const hits = entries.filter((e) => matchesQuery(e, query))
  const groups: SearchGroup[] = []
  for (const c of CATEGORIES) {
    const list = hits.filter((e) => e.category === c.id)
    if (list.length) groups.push({ category: c.id, entries: list })
  }
  return groups
}
