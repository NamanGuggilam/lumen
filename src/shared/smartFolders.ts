/**
 * Smart folders: a folder with site rules collects matching tabs by itself. Pure helpers (parsing, matching).
 *
 * A rule is a site ("arxiv.org" also matches its subdomains: "export.arxiv.org"), or a site + path prefix
 * ("github.com/NamanGuggilam"), or a wildcard host ("*.edu"). Scheme, "www." and trailing slashes are ignored.
 */
import type { Folder } from './model'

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
