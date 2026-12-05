/**
 * The sidebar's extra sections (shown while tabs are only in the top bar): Continue, Now playing, On this page. Pure helpers: the page scripts, cleaning what comes back, and the wording.
 */

// ── On this page (outline) ──────────────────────────────────────────────────

export interface OutlineItem {
  /** 1–3 (h1–h3). */
  level: number
  text: string
  /** Position among the page's headings: what `outlineJumpScript` scrolls to. */
  index: number
}

export const OUTLINE_MAX_ITEMS = 60
export const OUTLINE_MAX_CHARS = 90
const HEADINGS = 'h1, h2, h3'

/** Run in the page's isolated world: the visible h1–h3 headings, in order. */
export function outlineScript(): string {
  return `(() => {
  const out = [];
  const all = document.querySelectorAll(${JSON.stringify(HEADINGS)});
  for (let i = 0; i < all.length && out.length < ${OUTLINE_MAX_ITEMS}; i++) {
    const h = all[i];
    const text = (h.innerText || '').replace(/\\s+/g, ' ').trim();
    if (!text || !h.getClientRects().length) continue;
    out.push({ level: Number(h.tagName[1]), text: text.slice(0, ${OUTLINE_MAX_CHARS}), index: i });
  }
  return out;
})()`
}

/** Run in the page's isolated world: scroll heading number `index` into view. */
export function outlineJumpScript(index: number): string {
  return `(() => { const h = document.querySelectorAll(${JSON.stringify(HEADINGS)})[${Math.max(0, Math.floor(index))}]; if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' }); return !!h })()`
}

/** Never trust what a page returns: keep well-formed items only. */
export function sanitizeOutline(raw: unknown): OutlineItem[] {
  if (!Array.isArray(raw)) return []
  const out: OutlineItem[] = []
  for (const r of raw as Partial<OutlineItem>[]) {
    if (!r || typeof r.text !== 'string' || typeof r.level !== 'number' || typeof r.index !== 'number') continue
    const text = r.text.replace(/\s+/g, ' ').trim().slice(0, OUTLINE_MAX_CHARS)
    if (!text || !Number.isInteger(r.index) || r.index < 0) continue
    out.push({ level: Math.min(3, Math.max(1, Math.round(r.level))), text, index: r.index })
    if (out.length >= OUTLINE_MAX_ITEMS) break
  }
  return out
}

// ── Continue (recent pages) ─────────────────────────────────────────────────

export interface RecentPage {
  url: string
  title: string
}
export const RECENT_PAGES_MAX = 3

/** The most recent history pages that are not open right now, one per site path, newest first. */
export function recentPages(history: readonly { url: string; title: string }[], openUrls: readonly string[], max = RECENT_PAGES_MAX): RecentPage[] {
  const key = (u: string) => {
    try {
      const x = new URL(u)
      return x.origin + x.pathname.replace(/\/+$/, '')
    } catch {
      return u
    }
  }
  const open = new Set(openUrls.map(key))
  const seen = new Set<string>()
  const out: RecentPage[] = []
  for (const h of history) {
    if (!/^https?:/i.test(h.url)) continue
    const k = key(h.url)
    if (open.has(k) || seen.has(k)) continue
    seen.add(k)
    out.push({ url: h.url, title: h.title || h.url })
    if (out.length >= max) break
  }
  return out
}
