/**
 * Smart folders: a folder with site rules collects matching tabs by itself. Pure helpers (parsing, matching).
 *
 * A rule is a site ("arxiv.org" also matches its subdomains: "export.arxiv.org"), or a site + path prefix
 * ("github.com/NamanGuggilam"), or a wildcard host ("*.edu"). Scheme, "www." and trailing slashes are ignored.
 */
import type { Folder, Tab } from './model'

export const SMART_FOLDER_MAX_RULES = 30
const RULE_MAX = 200

/** One rule, cleaned; null when it can't match anything. */
export function normalizeRule(raw: string): string | null {
  let r = raw.trim().toLowerCase()
  if (!r) return null
  r = r.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
  if (!r || r.length > RULE_MAX || /\s/.test(r)) return null
  const host = r.split('/')[0]!
  if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/.test(host)) return null
  // A plain host needs a dot ("arxiv.org"), unless it is localhost or has a port; "*.edu" is fine as is.
  if (!host.startsWith('*.') && !host.includes('.') && !host.startsWith('localhost') && !host.includes(':')) return null
  return r
}

/** "arxiv.org, github.com/me\nnature.com" → cleaned, unique, capped. */
export function parseRules(text: string): string[] {
  const out: string[] = []
  for (const part of text.split(/[\n,]+/)) {
    const r = normalizeRule(part)
    if (r && !out.includes(r)) out.push(r)
    if (out.length >= SMART_FOLDER_MAX_RULES) break
  }
  return out
}

/** Does this URL fall under the rule? http(s) pages only. */
export function ruleMatches(rule: string, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  const host = u.host.replace(/^www\./, '')
  const slash = rule.indexOf('/')
  const rHost = slash < 0 ? rule : rule.slice(0, slash)
  const rPath = slash < 0 ? '' : rule.slice(slash)
  const hostOk = rHost.startsWith('*.') ? host.endsWith(rHost.slice(1)) : host === rHost || host.endsWith('.' + rHost)
  if (!hostOk) return false
  if (!rPath) return true
  const path = u.pathname.toLowerCase().replace(/\/+$/, '')
  return path === rPath || path.startsWith(rPath + '/')
}

/** The first smart folder (in list order) of this Space whose rules match the URL. */
export function matchSmartFolder(url: string, folders: readonly Pick<Folder, 'id' | 'spaceId' | 'order' | 'rules'>[], spaceId: string): string | null {
  const mine = folders.filter((f) => f.spaceId === spaceId && f.rules?.length).sort((a, b) => a.order - b.order)
  return mine.find((f) => f.rules!.some((r) => ruleMatches(r, url)))?.id ?? null
}

// ── suggestions ─────────────────────────────────────────────────────────────

/** This many loose tabs on one site make Lumen offer a folder for it. */
export const FOLDER_SUGGEST_MIN_TABS = 3
export const FOLDER_SUGGEST_TOAST_PREFIX = 'folder-suggest:'

export interface FolderSuggestion {
  spaceId: string
  /** The shared site, as a smart-folder rule ("github.com"). */
  site: string
  tabIds: string[]
}

/** What a declined suggestion is remembered by. */
export function suggestionKey(spaceId: string, site: string): string {
  return `${spaceId}|${site}`
}

/** The site of an http(s) page as a rule ("www.github.com/x" → "github.com"), else null. */
export function siteOf(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return normalizeRule(u.host)
  } catch {
    return null
  }
}

type LooseTab = Pick<Tab, 'id' | 'spaceId' | 'url' | 'folderId' | 'parentId' | 'pinned' | 'favoriteId' | 'snoozedUntil'>

/** Loose = top level of its Space: not in a folder, not a subpage, not locked, not a favorite, not snoozed. */
export function isLooseTab(t: LooseTab): boolean {
  return !t.folderId && !t.parentId && !t.pinned && !t.favoriteId && t.snoozedUntil === undefined
}

/**
 * Folders worth offering in this Space, most tabs first: each site with at least FOLDER_SUGGEST_MIN_TABS loose tabs,
 * unless a smart folder already covers it or the offer was declined before. Ties keep the order the sites were seen.
 */
export function folderSuggestions(
  tabs: readonly LooseTab[],
  folders: readonly Pick<Folder, 'id' | 'spaceId' | 'order' | 'rules'>[],
  spaceId: string,
  declined: ReadonlySet<string>,
): FolderSuggestion[] {
  const bySite = new Map<string, string[]>()
  for (const t of tabs) {
    if (t.spaceId !== spaceId || !isLooseTab(t)) continue
    const site = siteOf(t.url)
    if (!site || declined.has(suggestionKey(spaceId, site)) || matchSmartFolder(t.url, folders, spaceId)) continue
    bySite.set(site, [...(bySite.get(site) ?? []), t.id])
  }
  return [...bySite]
    .filter(([, ids]) => ids.length >= FOLDER_SUGGEST_MIN_TABS)
    .map(([site, tabIds]) => ({ spaceId, site, tabIds }))
    .sort((a, b) => b.tabIds.length - a.tabIds.length)
}

/**
 * Which suggestion to raise now. A site is offered only when its count of loose tabs has grown since the last look
 * (`seen`, updated here), so nothing is offered for tabs that were already there at launch, and a declined or ignored
 * site is not offered again until another tab joins it. Pass `prime` on the first look to record without offering.
 */
export function nextFolderSuggestion(spaceId: string, list: readonly FolderSuggestion[], seen: Map<string, number>, prime = false): FolderSuggestion | null {
  let pick: FolderSuggestion | null = null
  const keys = new Set<string>()
  for (const s of list) {
    const key = suggestionKey(s.spaceId, s.site)
    keys.add(key)
    const before = seen.get(key) ?? (prime ? Infinity : 0)
    if (!pick && s.tabIds.length > before) pick = s
    seen.set(key, s.tabIds.length)
  }
  // A site that dropped below the bar can be offered again when it comes back.
  for (const k of [...seen.keys()]) if (k.startsWith(`${spaceId}|`) && !keys.has(k)) seen.delete(k)
  return pick
}

export function folderSuggestionText(s: FolderSuggestion): string {
  return `Group ${s.tabIds.length} ${s.site} tabs into a folder?`
}
