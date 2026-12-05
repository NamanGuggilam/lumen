import { useEffect, useMemo, useRef, useState } from 'react'
import type { OverlayShowPayload } from '../../../shared/ipc'
import type { PaletteHistoryEntry, PaletteIndex, PaletteItem, PaletteResults } from '../../../shared/palette'
import { PAGE_SEARCH_MIN_CHARS, type PageContentMatch } from '../../../shared/pageSearch'
import { mergeSuggestions, prepareIndex, rankPalette, type PreparedIndex } from '../../../shared/paletteRank'
import { displayUrl } from '../../../shared/url'
import { useUi } from '../stores/ui'
import { PaletteCard } from './palette'

const api = window.browserAPI

/** The prepared index lives for the overlay's lifetime; main pushes a new one whenever it changes. */
let prepared: PreparedIndex | null = null
const listeners = new Set<() => void>()
function setIndex(index: PaletteIndex): void {
  prepared = prepareIndex(index)
  for (const l of listeners) l()
}
api.on('palette:index', setIndex)
void api.invoke('palette:index').then(setIndex).catch(() => {})

const SUGGEST_DEBOUNCE_MS = 120

/** Deep-history rows (FTS) not already shown → appended to History, capped like the others. */
function mergeDeepHistory(results: PaletteResults, rows: PaletteHistoryEntry[], max: number): PaletteResults {
  if (!rows.length) return results
  const shown = new Set(results.sections.flatMap((s) => s.items.map((i) => (i.action.kind === 'open' ? i.action.url : ''))))
  const tabs = new Set(results.sections.find((s) => s.section === 'tabs')?.items.map((i) => i.subtitle) ?? [])
  const extra: PaletteItem[] = rows
    .filter((r) => !shown.has(r.url) && !tabs.has(displayUrl(r.url)))
    .map((r) => ({ key: `deep:${r.url}`, section: 'history', title: r.title || displayUrl(r.url), subtitle: displayUrl(r.url), score: 0, action: { kind: 'open', url: r.url } }))
  const history = results.sections.find((s) => s.section === 'history')
  const room = max - (history?.items.length ?? 0)
  if (room <= 0 || !extra.length) return results
  const add = extra.slice(0, room)
  const sections = history
    ? results.sections.map((s) => (s === history ? { ...s, items: [...s.items, ...add] } : s))
    : (() => {
        const out = [...results.sections]
        const at = out.findIndex((s) => s.section === 'archived' || s.section === 'actions' || s.section === 'suggestions')
        out.splice(at < 0 ? out.length : at, 0, { section: 'history', items: add })
        return out
      })()
  return { ...results, sections }
}

/**
 * "In open pages": tabs whose page text contains the query, each with its excerpt. A tab already listed under Tabs
 * (its title or address matched) is not repeated. Placed right after Tabs.
 */
export function mergePageContent(results: PaletteResults, matches: PageContentMatch[], query: string, spaces: PaletteIndex['spaces'], max: number): PaletteResults {
  const listed = new Set(results.sections.flatMap((s) => s.items.map((i) => (i.action.kind === 'switchTab' ? i.action.tabId : ''))))
  const items: PaletteItem[] = matches
    .filter((m) => !listed.has(m.tabId))
    .slice(0, max)
    .map((m) => {
      const sp = spaces.find((s) => s.id === m.spaceId)
      return {
        key: `content:${m.tabId}`,
        section: 'content',
        title: m.title,
        subtitle: m.snippet,
        subtitleMatch: m.match,
        faviconUrl: m.faviconUrl,
        space: sp ? { id: sp.id, name: sp.name, color: sp.color, icon: sp.icon } : undefined,
        score: 0,
        action: { kind: 'findInTab', tabId: m.tabId, text: query.trim() },
      }
    })
  if (!items.length) return results
  const sections = results.sections.filter((s) => s.section !== 'content')
  const at = sections.findIndex((s) => s.section === 'tabs')
  sections.splice(at + 1, 0, { section: 'content', items })
  return { ...results, sections }
}

/**
 * ⌘T palette host: ranks locally on every keystroke (never waits on IPC), then merges web
 * suggestions and deep history as they arrive — stale replies (older seq / different query) are dropped.
 */
export function PaletteHost({ payload, glass, onClose }: { payload: OverlayShowPayload; glass: boolean; onClose: () => void }) {
  const settings = useUi((s) => s.state?.settings)
  const [query, setQuery] = useState('')
  const [, bump] = useState(0)
  const [suggestions, setSuggestions] = useState<{ query: string; items: string[] }>({ query: '', items: [] })
  const [deep, setDeep] = useState<{ query: string; rows: PaletteHistoryEntry[] }>({ query: '', rows: [] })
  const [content, setContent] = useState<{ query: string; matches: PageContentMatch[] }>({ query: '', matches: [] })
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const l = () => bump((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])

  const max = settings?.palette.maxPerSection ?? 5
  const local = useMemo<PaletteResults>(() => {
    if (!prepared) return { query, top: null, sections: [] }
    return rankPalette(prepared, query, { maxPerSection: max, includeArchived: settings?.palette.includeArchived ?? true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, max, settings?.palette.includeArchived, prepared])

  // Async: suggestions + deep history, debounced; each keystroke supersedes the previous request.
  useEffect(() => {
    const q = query.trim()
    const mySeq = ++seq.current
    if (!q) {
      setLoading(false)
      return
    }
    const wantSuggest = settings?.search.suggestions ?? true
    const wantContent = settings?.palette.searchPageText ?? true
    setLoading(wantSuggest)
    const t = setTimeout(() => {
      if (wantSuggest)
        void api.invoke('palette:suggest', { query: q, seq: mySeq }).then((r) => {
          if (r.seq !== seq.current) return
          setSuggestions({ query, items: r.suggestions })
          setLoading(false)
        })
      if (q.length >= 3)
        void api.invoke('palette:history', { query: q, seq: mySeq }).then((r) => {
          if (r.seq === seq.current) setDeep({ query, rows: r.entries })
        })
      if (wantContent && q.length >= PAGE_SEARCH_MIN_CHARS)
        void api.invoke('palette:content', { query: q, seq: mySeq }).then((r) => {
          if (r.seq === seq.current) setContent({ query, matches: r.matches })
        })
    }, SUGGEST_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [query, settings?.search.suggestions, settings?.palette.searchPageText])

  let results = local
  if (deep.query === query) results = mergeDeepHistory(results, deep.rows, max)
  if (content.query === query && prepared) results = mergePageContent(results, content.matches, query, prepared.index.spaces, max)
  if (suggestions.query === query) results = mergeSuggestions(results, suggestions.items, query)

  return (
    <PaletteCard
      results={results}
      query={query}
      onQuery={setQuery}
      onExecute={(item) => void api.invoke('palette:execute', { action: item.action })}
      onClose={onClose}
      loadingSuggestions={loading}
      glass={glass}
      contentRect={payload.contentRect}
    />
  )
}
