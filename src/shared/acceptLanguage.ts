/**
 * Language preferences: the macOS preferred-language list becomes navigator.languages and the
 * Accept-Language header. Pure (no Electron).
 *
 * Chromium builds both from one comma-separated list (CDP Emulation.setUserAgentOverride
 * `acceptLanguage`, or session.setUserAgent's second argument): navigator.languages is the list and
 * the header gets Chrome-style q-values. `acceptLanguageHeader` mirrors that formatting so tests can
 * assert exactly what goes on the wire.
 */

/** Chrome's fallback when the OS reports nothing. */
export const FALLBACK_LANGUAGES: readonly string[] = ['en-US']

/** Apple writes Chinese as zh-Hans-CN / zh-Hant-TW; Chrome (and the web) use zh-CN / zh-TW. */
function chromeTag(tag: string): string {
  const m = /^zh-(Hans|Hant)(?:-([A-Za-z]{2}))?$/.exec(tag)
  if (!m) return tag
  const region = m[2]?.toUpperCase() ?? (m[1] === 'Hans' ? 'CN' : 'TW')
  return `zh-${region}`
}

/** Trim, drop empties and anything that isn't a BCP-47-ish tag, map Apple tags, dedupe in order. */
export function normalizeLanguages(list: readonly string[] | undefined | null): string[] {
  const out: string[] = []
  for (const raw of list ?? []) {
    const tag = chromeTag(raw.trim().replace(/_/g, '-'))
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)) continue
    if (!out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag)
  }
  return out.length ? out : [...FALLBACK_LANGUAGES]
}

/** The comma list handed to Chromium (it derives navigator.languages and the header from it). */
export function acceptLanguageList(list: readonly string[] | undefined | null): string {
  return normalizeLanguages(list).join(',')
}

/** Accept-Language as Chrome sends it: first tag bare, then q=0.9, 0.8 … never below 0.1. */
export function acceptLanguageHeader(list: readonly string[] | undefined | null): string {
  return normalizeLanguages(list)
    .map((tag, i) => (i === 0 ? tag : `${tag};q=${Math.max(10 - i, 1) / 10}`))
    .join(',')
}
