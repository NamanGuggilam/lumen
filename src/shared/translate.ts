/**
 * Translate a web page (Chromium's built-in translator is not part of Electron). A page is shown through Google
 * Translate's web proxy, the same thing "Open in Google Translate" does: `example.com/x` →
 * `example-com.translate.goog/x?_x_tr_sl=auto&_x_tr_tl=en…`. Links on the translated page stay translated; "Show
 * original" maps the address back. Google fetches the page itself, so content that needs your sign-in to that
 * site is not translated (Google sees the public page). Pure helpers, unit-tested.
 */

export const TRANSLATE_PROXY_SUFFIX = '.translate.goog'
const TR_PARAM = /^_x_tr_/

/** Google Translate's code for a BCP 47 language: base subtag, except Chinese keeps its script/region. */
export function translateCode(lang: string): string {
  const l = lang.trim().replace('_', '-')
  if (!l) return 'en'
  const [base, ...rest] = l.split('-')
  const b = base!.toLowerCase()
  if (b === 'zh') return rest.some((r) => /^(tw|hk|mo|hant)$/i.test(r)) ? 'zh-TW' : 'zh-CN'
  if (b === 'iw') return 'he'
  return b
}

/** Base language of a tag ("en-GB" → "en"), lower-case; '' for none. */
export function baseLang(lang: string | null | undefined): string {
  return (lang ?? '').trim().split(/[-_]/)[0]!.toLowerCase()
}

/** True when an address is already Google Translate's proxy view. */
export function isTranslatedUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith(TRANSLATE_PROXY_SUFFIX)
  } catch {
    return false
  }
}

/** Can this page go through the proxy? Public http(s) host names only (no IPs, localhost, single-label hosts). */
export function canTranslateUrl(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (u.port || u.username || u.password) return false
  const h = u.hostname
  if (!h.includes('.') || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return false
  if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false
  return true
}

/** The translated view of `url` into `target` (a Google code, see translateCode). Null when it can't be proxied. */
export function translatedUrl(url: string, target: string): string | null {
  if (isTranslatedUrl(url)) return url
  if (!canTranslateUrl(url)) return null
  const u = new URL(url)
  // Hyphens double, dots become hyphens: my-site.example.com → my--site-example-com.translate.goog
  const host = u.hostname.replace(/-/g, '--').replace(/\./g, '-') + TRANSLATE_PROXY_SUFFIX
  const out = new URL(`https://${host}${u.pathname}${u.search}${u.hash}`)
  const tl = translateCode(target)
  out.searchParams.set('_x_tr_sl', 'auto')
  out.searchParams.set('_x_tr_tl', tl)
  out.searchParams.set('_x_tr_hl', tl)
  out.searchParams.set('_x_tr_pto', 'wapp') // as Google's own "translated web page" links
  if (u.protocol === 'http:') out.searchParams.set('_x_tr_sch', 'http')
  return out.toString()
}

/** The original page behind a translated view (or the url itself when it isn't one). */
export function originalUrl(url: string): string {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return url
  }
  if (!u.hostname.endsWith(TRANSLATE_PROXY_SUFFIX)) return url
  const enc = u.hostname.slice(0, -TRANSLATE_PROXY_SUFFIX.length)
  const host = enc.replace(/--/g, '\u0000').replace(/-/g, '.').replace(/\u0000/g, '-')
  const scheme = u.searchParams.get('_x_tr_sch') === 'http' ? 'http' : 'https'
  for (const k of [...u.searchParams.keys()]) if (TR_PARAM.test(k)) u.searchParams.delete(k)
  const q = u.searchParams.toString()
  return `${scheme}://${host}${u.pathname}${q ? '?' + q : ''}${u.hash}`
}

/**
 * Offer translation for a page: its declared language is known and none of yours share its base language.
 * Pages without a `lang` are not offered (the button in the page menu still works).
 */
export function shouldOfferTranslation(pageLang: string | null | undefined, userLangs: readonly string[]): boolean {
  const p = baseLang(pageLang)
  if (!p || p === 'und' || p === 'zxx' || p === 'mul') return false
  const mine = new Set(userLangs.map(baseLang).filter(Boolean))
  if (mine.size === 0) mine.add('en')
  return !mine.has(p === 'iw' ? 'he' : p)
}

/** "French", "Japanese"… for a language tag, in English (Intl), or the tag itself. */
export function languageName(lang: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(baseLang(lang) === 'zh' ? lang : baseLang(lang)) ?? lang
  } catch {
    return lang
  }
}
