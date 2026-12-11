/**
 * Palette ranking: pure, allocation-light, runs in the overlay renderer on every keystroke.
 * Call `prepareIndex` once per pushed index, then `rankPalette` per keystroke.
 */
import { sceneNameFromQuery } from './scenes'
import type {
  PaletteAction,
  PaletteActionEntry,
  PaletteArchivedEntry,
  PaletteBookmarkEntry,
  PaletteHistoryEntry,
  PaletteIndex,
  PaletteItem,
  PaletteResults,
  PaletteSection,
  PaletteTabEntry,
  RankOptions,
} from './palette'
import { PALETTE_SECTIONS } from './palette'
import { displayUrl, looksLikeUrl, resolveInput } from './url'

// ── tuning ──────────────────────────────────────────────────────────────────
const CHAR = 8 // per matched char
const SUBSTRING = 40 // contiguous match
const BOUNDARY = 30 // substring starts at a word boundary
const PREFIX = 20 // substring starts at index 0
const EXACT = 60 // whole text equals the token
const WORD_END = 8
const SUB_BOUNDARY = 12 // per boundary-start char in a subsequence match
const SUB_CONSECUTIVE = 8
const SUB_GAP = 1.5
const SUB_CAP = 35 // a subsequence match can never beat a substring match
const LENGTH_PENALTY = 0.05
const HOST_WEIGHT = 1.4
const URL_WEIGHT = 0.8
const KEYWORD_WEIGHT = 0.7
const BOOKMARK_BOOST = 1.15 // saved on purpose, so it edges out equally good history
const CURRENT_SPACE_BOOST = 1.3
const LOCKED_BOOST = 1.08
const MAX_FUZZY_TOKEN = 64

const POS = new Int32Array(MAX_FUZZY_TOKEN + 1)
let posCount = 0

function isSep(c: number): boolean {
  // space / . - _ : ? & = # ( ,
  return c === 32 || c === 47 || c === 46 || c === 45 || c === 95 || c === 58 || c === 63 || c === 38 || c === 61 || c === 35 || c === 40 || c === 44
}

function isBoundary(orig: string, i: number): boolean {
  if (i === 0) return true
  const p = orig.charCodeAt(i - 1)
  if (isSep(p)) return true
  const c = orig.charCodeAt(i)
  return c >= 65 && c <= 90 && p >= 97 && p <= 122 // camelCase
}

/**
 * Score one token against one text. `lower` is the lowercased `orig`. Returns 0 for no match.
 * Matched positions are left in POS[0..posCount).
 */
function matchToken(t: string, lower: string, orig: string, subseq: boolean): number {
  const l = t.length
  const n = lower.length
  if (l === 0 || l > n) return 0
  const lenPen = Math.min(n, 200) * LENGTH_PENALTY

  // 1) substring: best of the first few occurrences (boundary-start preferred)
  let idx = lower.indexOf(t)
  if (idx >= 0) {
    let best = -1
    let bestIdx = idx
    for (let tries = 0; idx >= 0 && tries < 3; tries++) {
      let s = CHAR * l + SUBSTRING - Math.min(idx, 40) * 0.25
      if (isBoundary(orig, idx)) s += BOUNDARY
      if (idx === 0) s += PREFIX
      const e = idx + l
      if (e === n) s += n === l ? EXACT : WORD_END
      else if (isSep(orig.charCodeAt(e))) s += WORD_END
      if (s > best) {
        best = s
        bestIdx = idx
      }
      idx = lower.indexOf(t, idx + 1)
    }
    if (l <= MAX_FUZZY_TOKEN) {
      for (let k = 0; k < l; k++) POS[k] = bestIdx + k
      posCount = l
    } else posCount = 0
    return Math.max(1, best - lenPen)
  }

  if (!subseq || l > MAX_FUZZY_TOKEN || l < 2) return 0

  // 2) subsequence: greedy forward, then tighten backwards from the end
  let ti = 0
  let end = -1
  for (let i = 0; i < n; i++) {
    if (lower.charCodeAt(i) === t.charCodeAt(ti)) {
      ti++
      if (ti === l) {
        end = i
        break
      }
    }
  }
  if (end < 0) return 0
  ti = l - 1
  for (let i = end; i >= 0; i--) {
    if (lower.charCodeAt(i) === t.charCodeAt(ti)) {
      POS[ti] = i
      if (--ti < 0) break
    }
  }
  const span = end - POS[0]! + 1
  if (span > l * 4 + 10) return 0
  let s = CHAR * l
  for (let k = 0; k < l; k++) {
    const p = POS[k]!
    if (isBoundary(orig, p)) s += SUB_BOUNDARY
    if (k === 0) s += p === 0 ? 15 : -Math.min(p, 10) * 0.5
    else {
      const prev = POS[k - 1]!
      if (p === prev + 1) s += SUB_CONSECUTIVE
      else s -= Math.min(p - prev - 1, 10) * SUB_GAP
    }
  }
  posCount = l
  return Math.max(1, Math.min(s, CHAR * l + SUB_CAP) - lenPen)
}

/** 32-bit character-class mask (superset-safe prefilter: collisions only cause false positives). */
function charMask(s: string): number {
  let m = 0
  for (let i = 0; i < s.length; i++) m |= 1 << (s.charCodeAt(i) & 31)
  return m
}

function tokenize(query: string): string[] {
  const q = query.trim().toLowerCase()
  return q ? q.split(/\s+/) : []
}

function pushRange(ranges: [number, number][], start: number, end: number): void {
  ranges.push([start, end])
}

function mergeRanges(ranges: [number, number][]): [number, number][] {
  if (ranges.length < 2) return ranges
  ranges.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = [ranges[0]!]
  for (let i = 1; i < ranges.length; i++) {
    const last = out[out.length - 1]!
    const r = ranges[i]!
    if (r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else out.push(r)
  }
  return out
}

/** Highlight ranges of every token in `text` (each token matched independently). */
function titleRanges(tokens: string[], lower: string, orig: string): [number, number][] {
  const ranges: [number, number][] = []
  for (const t of tokens) {
    if (!matchToken(t, lower, orig, true)) continue
    // contiguous runs of POS
    let start = POS[0]!
    for (let k = 1; k < posCount; k++) {
      if (POS[k] !== POS[k - 1]! + 1) {
        pushRange(ranges, start, POS[k - 1]! + 1)
        start = POS[k]!
      }
    }
    if (posCount > 0) pushRange(ranges, start, POS[posCount - 1]! + 1)
  }
  return mergeRanges(ranges)
}

/**
 * Case-insensitive fuzzy match. Every whitespace-separated token must match (any order);
 * scores add. Returns null when any token misses.
 */
export function fuzzyMatch(query: string, text: string): { score: number; ranges: [number, number][] } | null {
  const tokens = tokenize(query)
  if (tokens.length === 0) return { score: 0, ranges: [] }
  const lower = text.toLowerCase()
  const orig = lower.length === text.length ? text : lower
  let score = 0
  for (const t of tokens) {
    const s = matchToken(t, lower, orig, true)
    if (!s) return null
    score += s
  }
  return { score, ranges: titleRanges(tokens, lower, orig) }
}

// ── prepared index ──────────────────────────────────────────────────────────

interface Searchable {
  title: string
  titleLower: string
  /** Host without "www.", lowercased. */
  host: string
  /** host + path + query, lowercased, scheme and "www." removed. */
  urlKey: string
  /** charMask(titleLower + urlKey). */
  mask: number
}

interface PTab extends Searchable {
  e: PaletteTabEntry
}
interface PHist extends Searchable {
  e: PaletteHistoryEntry
  boost: number
  open: boolean
}
interface PBook extends Searchable {
  e: PaletteBookmarkEntry
  open: boolean
}
interface PArch extends Searchable {
  e: PaletteArchivedEntry
}
interface PAction {
  e: PaletteActionEntry
  titleLower: string
  keywords: string
  mask: number
}

export interface PreparedIndex {
  index: PaletteIndex
  tabs: PTab[]
  history: PHist[]
  bookmarks: PBook[]
  archived: PArch[]
  actions: PAction[]
  spaces: Map<string, PaletteIndex['spaces'][number]>
}

/** Cheap URL normalisation (no `new URL`): drops scheme, "www.", trailing slash, #fragment. */
function splitUrl(url: string): { host: string; urlKey: string } {
  let s = url.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
  const hash = s.indexOf('#')
  if (hash >= 0) s = s.slice(0, hash)
  if (s.startsWith('www.')) s = s.slice(4)
  if (s.endsWith('/')) s = s.slice(0, -1)
  s = s.toLowerCase()
  let h = 0
  while (h < s.length) {
    const c = s.charCodeAt(h)
    if (c === 47 || c === 63) break
    h++
  }
  let host = s.slice(0, h)
  const colon = host.lastIndexOf(':')
  if (colon > 0) host = host.slice(0, colon)
  return { host, urlKey: s }
}

function searchable(title: string, url: string): Searchable {
  const { host, urlKey } = splitUrl(url)
  const t = title || displayUrl(url)
  const titleLower = t.toLowerCase()
  return { title: t, titleLower, host, urlKey, mask: charMask(titleLower) | charMask(urlKey) }
}

/** Precompute lowercase fields, hosts and open-tab dedupe flags. Call once per index push. */
/** Queries this short only search the top SHORT_QUERY_HISTORY history rows (by frecency). */
export const SHORT_QUERY_CHARS = 2
export const SHORT_QUERY_HISTORY = 2000

export function prepareIndex(index: PaletteIndex): PreparedIndex {
  const tabs = index.tabs.map((e) => ({ e, ...searchable(e.title, e.url) }))
  const openKeys = new Set<string>()
  for (const t of tabs) openKeys.add(t.urlKey)
  const bookmarks = (index.bookmarks ?? []).map((e) => {
    const s = searchable(e.title, e.url)
    return { e, ...s, open: openKeys.has(s.urlKey) }
  })
  const bookmarkKeys = new Set(bookmarks.map((b) => b.urlKey))
  // Most-used first: short queries only scan the head of this list.
  const history = [...index.history].sort((a, b) => b.frecency - a.frecency).map((e) => {
    const s = searchable(e.title, e.url)
    // A bookmarked page is listed under Bookmarks, not twice.
    return { e, ...s, boost: 1 + 0.12 * Math.log(1 + Math.max(0, e.frecency)), open: openKeys.has(s.urlKey) || bookmarkKeys.has(s.urlKey) }
  })
  const archived = index.archived.map((e) => ({ e, ...searchable(e.title, e.url) }))
  const actions = index.actions.map((e) => ({
    e,
    titleLower: e.title.toLowerCase(),
    keywords: e.keywords.join(' ').toLowerCase(),
    mask: charMask(e.title.toLowerCase()) | charMask(e.keywords.join(' ').toLowerCase()),
  }))
  return { index, tabs, history, bookmarks, archived, actions, spaces: new Map(index.spaces.map((s) => [s.id, s])) }
}

// ── ranking ─────────────────────────────────────────────────────────────────

/** Sum of per-token best scores over title / host / url; 0 if any token matches nowhere. */
function scoreSearchable(tokens: string[], masks: number[], s: Searchable): number {
  let total = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if ((masks[i]! & ~s.mask) !== 0) return 0
    let best = matchToken(t, s.titleLower, s.title, true)
    const h = matchToken(t, s.host, s.host, true) * HOST_WEIGHT
    if (h > best) best = h
    // URL path is a last resort: skip when title/host already matched and the token is short
    if ((best === 0 || t.length > 2) && s.urlKey.length > s.host.length) {
      const u = matchToken(t, s.urlKey, s.urlKey, false) * URL_WEIGHT
      if (u > best) best = u
    }
    if (!best) return 0
    total += best
  }
  return total
}

class TopK<T> {
  readonly items: { score: number; v: T }[] = []
  constructor(private readonly k: number) {}
  add(score: number, v: T): void {
    const a = this.items
    if (a.length >= this.k && score <= a[a.length - 1]!.score) return
    let i = a.length
    while (i > 0 && a[i - 1]!.score < score) i--
    a.splice(i, 0, { score, v })
    if (a.length > this.k) a.pop()
  }
}

const decay = (age: number, halfLifeMs: number) => 1 / (1 + Math.max(0, age) / halfLifeMs)

export interface PaletteRankOptions extends RankOptions {
  /** Defaults to the index's activeSpaceId. */
  activeSpaceId?: string
}

export function rankPalette(prep: PreparedIndex, query: string, opts: PaletteRankOptions = {}): PaletteResults {
  const idx = prep.index
  const max = opts.maxPerSection ?? 5
  const includeArchived = opts.includeArchived ?? true
  const now = opts.now ?? Date.now()
  const active = opts.activeSpaceId ?? idx.activeSpaceId
  const q = query.trim()
  const tokens = tokenize(q)
  const masks = tokens.map(charMask)
  const sections = new Map<PaletteSection, PaletteItem[]>()

  const tabItem = (t: PTab, score: number, ranges?: [number, number][]): PaletteItem => {
    const sp = t.e.spaceId !== active ? prep.spaces.get(t.e.spaceId) : undefined
    return {
      key: `tab:${t.e.id}`,
      section: 'tabs',
      title: t.title,
      subtitle: displayUrl(t.e.url),
      faviconUrl: t.e.faviconUrl,
      ...(sp ? { space: { id: sp.id, name: sp.name, color: sp.color, icon: sp.icon } } : {}),
      ...(ranges && ranges.length ? { titleMatches: ranges } : {}),
      score,
      action: { kind: 'switchTab', tabId: t.e.id },
    }
  }
  const actionItem = (a: PAction, score: number, ranges?: [number, number][]): PaletteItem => ({
    key: `act:${a.e.key}`,
    section: 'actions',
    title: a.e.title,
    ...(a.e.shortcut ? { shortcut: a.e.shortcut } : {}),
    ...(ranges && ranges.length ? { titleMatches: ranges } : {}),
    score,
    action: a.e.action,
  })

  if (tokens.length === 0) {
    // calm default: recent tabs (current Space first) and the first few actions
    const sorted = [...prep.tabs].sort((a, b) => {
      const sa = a.e.spaceId === active ? 1 : 0
      const sb = b.e.spaceId === active ? 1 : 0
      return sb - sa || b.e.lastFocusedAt - a.e.lastFocusedAt
    })
    const tabs = sorted.slice(0, max).map((t, i) => tabItem(t, 1000 - i))
    if (tabs.length) sections.set('tabs', tabs)
    const acts = prep.actions.slice(0, max).map((a, i) => actionItem(a, 1000 - i))
    if (acts.length) sections.set('actions', acts)
    return { query, top: null, sections: ordered(sections) }
  }

  // ── top row
  let top: PaletteItem
  if (looksLikeUrl(q)) {
    const url = resolveInput(q, idx.searchTemplate).url
    top = {
      key: 'top',
      section: 'top',
      title: `Go to ${displayUrl(url)}`,
      score: Number.MAX_SAFE_INTEGER,
      action: { kind: 'go', url },
    }
  } else {
    top = {
      key: 'top',
      section: 'top',
      title: `Search ${idx.engineName} for “${q}”`,
      score: Number.MAX_SAFE_INTEGER,
      action: { kind: 'search', query: q },
    }
  }

  // ── tabs
  const tabTop = new TopK<PTab>(max)
  for (const t of prep.tabs) {
    const s = scoreSearchable(tokens, masks, t)
    if (!s) continue
    const mult =
      (t.e.spaceId === active ? CURRENT_SPACE_BOOST : 1) *
      (t.e.locked ? LOCKED_BOOST : 1) *
      (1 + 0.05 * decay(now - t.e.lastFocusedAt, 6 * 3600e3))
    tabTop.add(s * mult, t)
  }
  if (tabTop.items.length)
    sections.set(
      'tabs',
      tabTop.items.map(({ score, v }) => tabItem(v, score, titleRanges(tokens, v.titleLower, v.title))),
    )

  const qLen = query.trim().length
  // ── bookmarks (skip URLs already open as a tab)
  const bookTop = new TopK<PBook>(max)
  const bookRows = qLen <= SHORT_QUERY_CHARS ? prep.bookmarks.slice(0, SHORT_QUERY_HISTORY) : prep.bookmarks
  for (const b of bookRows) {
    if (b.open) continue
    const s = scoreSearchable(tokens, masks, b)
    if (s) bookTop.add(s * BOOKMARK_BOOST * (1 + 0.03 * decay(now - b.e.addedAt, 90 * 24 * 3600e3)), b)
  }
  if (bookTop.items.length)
    sections.set(
      'bookmarks',
      bookTop.items.map(({ score, v }) => ({
        key: `bm:${v.e.id}`,
        section: 'bookmarks' as const,
        title: v.title,
        subtitle: v.e.folder ? `${v.e.folder} · ${displayUrl(v.e.url)}` : displayUrl(v.e.url),
        titleMatches: titleRanges(tokens, v.titleLower, v.title),
        score,
        action: { kind: 'open', url: v.e.url } as PaletteAction,
      })),
    )

  // ── history (skip URLs already open)
  const histTop = new TopK<PHist>(max)
  // 1–2 character queries match nearly everything: rank only the most-used pages (keeps keystrokes < 16ms).
  const histRows = qLen <= SHORT_QUERY_CHARS ? prep.history.slice(0, SHORT_QUERY_HISTORY) : prep.history
  for (const h of histRows) {
    if (h.open) continue
    const s = scoreSearchable(tokens, masks, h)
    if (s) histTop.add(s * h.boost, h)
  }
  if (histTop.items.length)
    sections.set(
      'history',
      histTop.items.map(({ score, v }) => ({
        key: `hist:${v.e.url}`,
        section: 'history' as const,
        title: v.title,
        subtitle: displayUrl(v.e.url),
        titleMatches: titleRanges(tokens, v.titleLower, v.title),
        score,
        action: { kind: 'open', url: v.e.url } as PaletteAction,
      })),
    )

  // ── archived
  if (includeArchived) {
    const archTop = new TopK<PArch>(max)
    for (const a of prep.archived) {
      const s = scoreSearchable(tokens, masks, a)
      if (s) archTop.add(s * (1 + 0.1 * decay(now - a.e.archivedAt, 7 * 24 * 3600e3)), a)
    }
    if (archTop.items.length)
      sections.set(
        'archived',
        archTop.items.map(({ score, v }) => ({
          key: `arch:${v.e.id}`,
          section: 'archived' as const,
          title: v.title,
          subtitle: displayUrl(v.e.url),
          faviconUrl: v.e.faviconUrl,
          titleMatches: titleRanges(tokens, v.titleLower, v.title),
          score,
          action: { kind: 'restoreArchived', id: v.e.id } as PaletteAction,
        })),
      )
  }

  // ── actions
  const actTop = new TopK<PAction>(max)
  for (const a of prep.actions) {
    let total = 0
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!
      if ((masks[i]! & ~a.mask) !== 0) {
        total = 0
        break
      }
      let best = matchToken(t, a.titleLower, a.e.title, true)
      if (a.keywords) {
        const k = matchToken(t, a.keywords, a.keywords, false) * KEYWORD_WEIGHT
        if (k > best) best = k
      }
      if (!best) {
        total = 0
        break
      }
      total += best
    }
    if (total) actTop.add(total, a)
  }
  const acts = actTop.items.map(({ score, v }) => actionItem(v, score, titleRanges(tokens, v.titleLower, v.e.title)))
  // "scene <name>": save this Space's arrangement under that name (first among the actions).
  const sceneName = sceneNameFromQuery(query)
  if (sceneName)
    acts.unshift({ key: 'act:scene:save', section: 'actions', title: `Save scene "${sceneName}"`, subtitle: 'The tabs of this Space, the split view and the open panel', score: Number.MAX_SAFE_INTEGER, action: { kind: 'saveScene', name: sceneName } })
  if (acts.length) sections.set('actions', acts)

  return { query, top, sections: ordered(sections) }
}

function ordered(m: Map<PaletteSection, PaletteItem[]>): PaletteResults['sections'] {
  const out: PaletteResults['sections'] = []
  for (const section of PALETTE_SECTIONS) {
    const items = m.get(section)
    if (items && items.length) out.push({ section, items })
  }
  return out
}

/**
 * Append (or replace) the async 'suggestions' section. Dropped when `query` no longer matches the
 * results; entries equal to the top row's search query (or each other) are removed.
 */
export function mergeSuggestions(
  results: PaletteResults,
  suggestions: readonly string[],
  query: string,
  max = 4,
): PaletteResults {
  if (results.query.trim() !== query.trim()) return results
  const seen = new Set<string>()
  if (results.top?.action.kind === 'search') seen.add(results.top.action.query.trim().toLowerCase())
  seen.add(query.trim().toLowerCase())
  const lowerQ = query.trim().toLowerCase()
  const items: PaletteItem[] = []
  for (const raw of suggestions) {
    const s = raw.trim()
    const k = s.toLowerCase()
    if (!s || seen.has(k)) continue
    seen.add(k)
    items.push({
      key: `sug:${s}`,
      section: 'suggestions',
      title: s,
      ...(k.startsWith(lowerQ) ? { titleMatches: [[0, lowerQ.length]] as [number, number][] } : {}),
      score: 1000 - items.length,
      action: { kind: 'search', query: s },
    })
    if (items.length >= max) break
  }
  const sections = results.sections.filter((s) => s.section !== 'suggestions')
  if (items.length) sections.push({ section: 'suggestions', items })
  return { ...results, sections }
}
