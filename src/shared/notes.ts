/**
 * Page notes: a scratchpad per page in the right panel's built-in Notes panel. Pure helpers; storage is the
 * `page_notes` table (AppCore). Private Spaces never store notes.
 */
export interface PageNote {
  key: string
  url: string
  title: string
  text: string
  updatedAt: number
}

/** What the Notes panel shows: the current page's note (null when the page can't have one) and the other notes. */
export interface NotesUiState {
  current: { key: string; url: string; title: string; text: string; private: boolean } | null
  recent: { key: string; url: string; title: string; preview: string; updatedAt: number }[]
}

export const NOTES_PANEL_ID = 'notes'
export const NOTES_PANEL_TITLE = 'Notes'
/** The built-in Claude panel (claude.ai in the Personal profile; never saved with the user's panels). */
export const CLAUDE_PANEL_ID = 'claude'
export const CLAUDE_PANEL_TITLE = 'Claude'
export const CLAUDE_URL = 'https://claude.ai/new'
export const NOTE_MAX_CHARS = 100_000
/** Other notes listed under the current one. */
export const NOTES_RECENT_LIMIT = 50
/** Most of a page sent to Claude ("Ask about this page"). */
export const CLAUDE_PAGE_MAX_CHARS = 120_000

/** Query parameters that only track you; they never make a different page. */
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|si)$/i

/**
 * The page a note belongs to: origin + path (no trailing slash) + meaningful query (sorted, tracking dropped).
 * The #fragment is ignored. Null for anything that is not http(s).
 */
export function noteKey(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b))
  const q = params.length ? '?' + new URLSearchParams(params).toString() : ''
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : ''
  return `${u.protocol}//${u.host.replace(/^www\./, '')}${path}${q}` // URL already lower-cases the host
}

/** First line of a note, for the list. */
export function notePreview(text: string, max = 120): string {
  const line = text.trim().split('\n').find((l) => l.trim()) ?? ''
  return line.length > max ? line.slice(0, max - 1) + '…' : line
}
