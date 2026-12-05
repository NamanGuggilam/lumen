/**
 * ⌘T "In open pages": find the typed text inside the pages you have open.
 *
 * Nothing is stored. When you type, main asks each loaded tab (in an isolated world) whether its visible text contains
 * the query and gets back only a short excerpt around the first match. Private Spaces and Lumen's own pages are never
 * asked.
 */
import type { ID } from './model'

/** Shorter queries match nearly every page. */
export const PAGE_SEARCH_MIN_CHARS = 3
/** Most rows returned for one query. */
export const PAGE_SEARCH_MAX_RESULTS = 8
/** A page that does not answer in time is skipped (a busy or frozen page never delays ⌘T). */
export const PAGE_SEARCH_TIMEOUT_MS = 300
const BEFORE_CHARS = 40
const AFTER_CHARS = 90

export interface RawPageMatch {
  before: string
  match: string
  after: string
}

export interface PageContentMatch {
  tabId: ID
  spaceId: ID
  title: string
  url: string
  faviconUrl?: string
  snippet: string
  /** The matched text inside `snippet`: [start, endExclusive). */
  match: [number, number]
}

/** Code run in the page's isolated world: null, or the text around the first case-insensitive match. */
export function pageSearchScript(query: string): string {
  return `(() => {
  const q = ${JSON.stringify(query.trim().toLowerCase())};
  const t = document.body ? document.body.innerText : '';
  const i = t.toLowerCase().indexOf(q);
  if (!q || i < 0) return null;
  return { before: t.slice(Math.max(0, i - ${BEFORE_CHARS}), i), match: t.slice(i, i + q.length), after: t.slice(i + q.length, i + q.length + ${AFTER_CHARS}) };
})()`
}

const squash = (s: string) => s.replace(/\s+/g, ' ')

/** One-line excerpt with the match's position: whitespace collapsed, cut at word boundaries, "…" where text was cut. */
export function contentSnippet(raw: RawPageMatch): { snippet: string; match: [number, number] } {
  let before = squash(raw.before).trimStart()
  const match = squash(raw.match)
  let after = squash(raw.after).trimEnd()
  if (raw.before.length >= BEFORE_CHARS) {
    const sp = before.indexOf(' ')
    before = '…' + (sp >= 0 && sp < before.length - 1 ? before.slice(sp + 1) : before)
  }
  if (raw.after.length >= AFTER_CHARS) {
    const sp = after.lastIndexOf(' ')
    after = (sp > 0 ? after.slice(0, sp) : after) + '…'
  }
  return { snippet: before + match + after, match: [before.length, before.length + match.length] }
}

export function isRawPageMatch(v: unknown): v is RawPageMatch {
  const r = v as RawPageMatch | null
  return !!r && typeof r.before === 'string' && typeof r.match === 'string' && typeof r.after === 'string' && r.match.length > 0
}
