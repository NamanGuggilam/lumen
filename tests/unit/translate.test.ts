import { describe, expect, it } from 'vitest'
import { canTranslateUrl, isTranslatedUrl, languageName, originalUrl, shouldOfferTranslation, translateCode, translatedUrl } from '../../src/shared/translate'

describe('translate via the Google Translate proxy', () => {
  it('builds the proxy address: dots → hyphens, hyphens doubled, path/query/hash kept', () => {
    expect(translatedUrl('https://www.lemonde.fr/international/article.html?id=3#top', 'en-US')).toBe(
      'https://www-lemonde-fr.translate.goog/international/article.html?id=3&_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en&_x_tr_pto=wapp#top',
    )
    expect(translatedUrl('https://my-site.example.de/', 'en')).toBe('https://my--site-example-de.translate.goog/?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en&_x_tr_pto=wapp')
    expect(translatedUrl('http://old.example.jp/a', 'en')).toContain('&_x_tr_sch=http')
  })
  it('round-trips back to the original page', () => {
    for (const u of ['https://www.lemonde.fr/international/article.html?id=3#top', 'https://my-site.example.de/', 'http://old.example.jp/a?q=1&r=2']) {
      expect(originalUrl(translatedUrl(u, 'en')!)).toBe(u)
    }
    expect(originalUrl('https://example.com/x')).toBe('https://example.com/x')
  })
  it('refuses what the proxy cannot reach: local, IPs, ports, non-web', () => {
    for (const u of ['http://localhost:3000/', 'http://127.0.0.1/', 'https://printer.local/', 'https://intranet/', 'https://a.com:8443/', 'file:///x.html', 'lumen://settings', 'nope']) {
      expect(canTranslateUrl(u), u).toBe(false)
      expect(translatedUrl(u, 'en'), u).toBe(null)
    }
    expect(isTranslatedUrl('https://www-lemonde-fr.translate.goog/')).toBe(true)
    expect(translatedUrl('https://www-lemonde-fr.translate.goog/?_x_tr_tl=en', 'de')).toBe('https://www-lemonde-fr.translate.goog/?_x_tr_tl=en') // already
  })
  it('language codes: base subtag; Chinese keeps its script', () => {
    expect(translateCode('en-US')).toBe('en')
    expect(translateCode('pt_BR')).toBe('pt')
    expect(translateCode('zh-Hant-TW')).toBe('zh-TW')
    expect(translateCode('zh-Hans')).toBe('zh-CN')
    expect(translateCode('')).toBe('en')
  })
  it('offers translation only when the page declares a language none of yours share', () => {
    expect(shouldOfferTranslation('fr', ['en-US'])).toBe(true)
    expect(shouldOfferTranslation('en-GB', ['en-US'])).toBe(false)
    expect(shouldOfferTranslation('de', ['en-US', 'de-DE'])).toBe(false)
    expect(shouldOfferTranslation('', ['en-US'])).toBe(false)
    expect(shouldOfferTranslation('und', ['en-US'])).toBe(false)
    expect(shouldOfferTranslation('ja', [])).toBe(true)
    expect(languageName('fr-CA')).toBe('French')
    expect(languageName('ja')).toBe('Japanese')
  })
})
