/** Web search suggestions: engine endpoints, defensive parsing, cancellation. Main process. */
import { looksLikeUrl } from '../../shared/url'
import type { Settings } from '../../shared/settings'

export type SearchEngine = Settings['search']['engine']

export const SUGGEST_MAX = 8
export const SUGGEST_TIMEOUT_MS = 1500

export interface FetchResponseLike {
  ok: boolean
  json(): Promise<unknown>
}
export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<FetchResponseLike>

/** Endpoint URL for an engine, or null when it has no public unauthenticated endpoint. */
export function suggestUrl(engine: SearchEngine, query: string): string | null {
  const q = encodeURIComponent(query)
  switch (engine) {
    case 'google':
      return `https://suggestqueries.google.com/complete/search?client=firefox&q=${q}`
    case 'duckduckgo':
      return `https://duckduckgo.com/ac/?q=${q}&type=list`
    case 'bing':
      return `https://api.bing.com/osjson.aspx?query=${q}`
    case 'brave':
      return `https://search.brave.com/api/suggest?q=${q}`
    default:
      return null
  }
}

/** Parses OpenSearch `[q, [s1, s2…]]`, DDG's `[{phrase}]`, and `{suggestions|phrases:[…]}`. Never throws. */
export function parseSuggestions(data: unknown, max = SUGGEST_MAX): string[] {
  const out: string[] = []
  const add = (v: unknown) => {
    const s =
      typeof v === 'string'
        ? v
        : v && typeof v === 'object'
          ? ((v as { phrase?: unknown }).phrase ?? (v as { text?: unknown }).text)
          : undefined
    if (typeof s !== 'string') return
    const t = s.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  try {
    let list: unknown[] = []
    if (Array.isArray(data)) {
      if (data.length >= 2 && Array.isArray(data[1])) list = data[1]
      else list = data.filter((v) => typeof v === 'object')
    } else if (data && typeof data === 'object') {
      const o = data as Record<string, unknown>
      const c = o.suggestions ?? o.phrases ?? o.results
      if (Array.isArray(c)) list = c
    }
    for (const v of list) {
      add(v)
      if (out.length >= max) break
    }
  } catch {
    /* defensive */
  }
  return out.slice(0, max)
}

export async function fetchSuggestions(
  query: string,
  engine: SearchEngine,
  fetchFn: FetchLike,
  signal?: AbortSignal,
  timeoutMs = SUGGEST_TIMEOUT_MS,
): Promise<string[]> {
  const q = query.trim()
  const url = q ? suggestUrl(engine, q) : null
  if (!url || signal?.aborted) return []
  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  const aborted = new Promise<null>((resolve) =>
    ac.signal.addEventListener('abort', () => resolve(null), { once: true }),
  )
  try {
    const run = (async () => {
      const res = await fetchFn(url, { signal: ac.signal })
      if (!res.ok) return null
      return await res.json()
    })()
    run.catch(() => undefined)
    const data = await Promise.race([run, aborted])
    return data == null ? [] : parseSuggestions(data)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export interface SuggestionServiceDeps {
  fetch: FetchLike
  settings: () => Pick<Settings, 'search'>
  timeoutMs?: number
}

/** One in-flight request at a time: a new query cancels the previous one. */
export class SuggestionService {
  private ac: AbortController | null = null
  constructor(private readonly deps: SuggestionServiceDeps) {}

  cancel(): void {
    this.ac?.abort()
    this.ac = null
  }

  async suggest(query: string): Promise<string[]> {
    this.cancel()
    const s = this.deps.settings().search
    const q = query.trim()
    if (!s.suggestions || !q || looksLikeUrl(q)) return []
    const ac = new AbortController()
    this.ac = ac
    const res = await fetchSuggestions(q, s.engine, this.deps.fetch, ac.signal, this.deps.timeoutMs)
    if (this.ac === ac) this.ac = null
    return ac.signal.aborted ? [] : res
  }
}
