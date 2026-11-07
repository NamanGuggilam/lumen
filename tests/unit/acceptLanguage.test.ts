import { describe, expect, it } from 'vitest'
import { acceptLanguageHeader, acceptLanguageList, normalizeLanguages } from '../../src/shared/acceptLanguage'

describe('acceptLanguage', () => {
  it('formats Chrome-style q-values', () => {
    expect(acceptLanguageHeader(['en-US'])).toBe('en-US')
    expect(acceptLanguageHeader(['en-US', 'es-419', 'fr'])).toBe('en-US,es-419;q=0.9,fr;q=0.8')
  })
  it('never goes below q=0.1', () => {
    const l = Array.from({ length: 12 }, (_, i) => `a${String.fromCharCode(98 + i)}`)
    const h = acceptLanguageHeader(l).split(',')
    expect(h[9]).toBe(`${l[9]};q=0.1`)
    expect(h[11]).toBe(`${l[11]};q=0.1`)
  })
  it('maps Apple Chinese tags, dedupes case-insensitively, drops junk', () => {
    expect(normalizeLanguages(['zh-Hans-CN', 'zh-Hant-TW', 'zh-Hans', 'EN-us', 'en-US', '', 'x'])).toEqual(['zh-CN', 'zh-TW', 'EN-us'])
    expect(normalizeLanguages(['en_GB'])).toEqual(['en-GB'])
  })
  it('falls back to en-US when empty', () => {
    expect(normalizeLanguages([])).toEqual(['en-US'])
    expect(acceptLanguageList(undefined)).toBe('en-US')
  })
  it('list is the plain comma form', () => {
    expect(acceptLanguageList(['de-DE', 'en-US'])).toBe('de-DE,en-US')
  })
})
