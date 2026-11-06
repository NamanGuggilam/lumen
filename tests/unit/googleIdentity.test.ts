import { describe, expect, it } from 'vitest'
import { chromeHintHeaders, chromeHints, greaseBrand } from '../../src/main/compat/clientHints'
import { resolveIdentity } from '../../src/main/compat/identity'
import { firefoxUserAgent, reduceChromeUA, rewriteRequestHeaders, userAgentFor } from '../../src/main/compat/userAgent'
import { applyGoogleIdentity, isGoogleIdentityUrl } from '../../src/shared/googleIdentity'

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const hints = chromeHints({ chromeVersion: '140.0.7339.80', platform: 'darwin', arch: 'arm64', platformVersion: '15.6.1' })
const base = { 'User-Agent': 'x Electron/45', 'sec-ch-ua': '"Chromium";v="140", "Electron";v="45"', 'sec-ch-ua-mobile': '?0', Accept: 'text/html' }
const GOOGLE = 'https://accounts.google.com/signin'

describe('chromeHints', () => {
  it('grease brand follows Chromium (major 140: Not=A?Brand v24; 156: Not:A-Brand v8)', () => {
    expect(greaseBrand(140)).toMatchObject({ brand: 'Not=A?Brand', version: '24' })
    expect(greaseBrand(156)).toMatchObject({ brand: 'Not:A-Brand', version: '8' })
  })
  it('brands: grease + Chromium + Google Chrome; full list consistent with the short list', () => {
    expect(hints.brands.map((b) => b.brand).sort()).toEqual(['Chromium', 'Google Chrome', 'Not=A?Brand'])
    expect(hints.brands.find((b) => b.brand === 'Google Chrome')?.version).toBe('140')
    expect(hints.fullVersionList.map((b) => b.brand)).toEqual(hints.brands.map((b) => b.brand))
    expect(hints.fullVersionList.find((b) => b.brand === 'Chromium')?.version).toBe('140.0.7339.80')
    expect(hints.fullVersionList.find((b) => b.brand === 'Not=A?Brand')?.version).toBe('24.0.0.0')
    for (const [i, b] of hints.brands.entries()) expect(hints.fullVersionList[i]!.version.startsWith(`${b.version}.`) || b.version === hints.fullVersionList[i]!.version.split('.')[0]).toBe(true)
    expect(hints).toMatchObject({ mobile: false, platform: 'macOS', architecture: 'arm', bitness: '64', model: '', uaFullVersion: '140.0.7339.80' })
  })
  it('header strings are in Chrome format', () => {
    const h = chromeHintHeaders(hints)
    expect(h['sec-ch-ua']).toBe('"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"')
    expect(h['sec-ch-ua-full-version-list']).toBe('"Chromium";v="140.0.7339.80", "Not=A?Brand";v="24.0.0.0", "Google Chrome";v="140.0.7339.80"')
    expect(h['sec-ch-ua-mobile']).toBe('?0')
    expect(h['sec-ch-ua-platform']).toBe('"macOS"')
    expect(h['sec-ch-ua-platform-version']).toBe('"15.6.1"')
    expect(h['sec-ch-ua-arch']).toBe('"arm"')
    expect(h['sec-ch-ua-model']).toBe('""')
  })
})

describe('header policy: chrome mode', () => {
  const opts = { url: GOOGLE, compat: true, platform: 'darwin', mode: 'chrome' as const, hints, chromeUA: CHROME_UA }
  it('Chrome UA, real brands, and the low-entropy hints always present', () => {
    const out = rewriteRequestHeaders({ 'User-Agent': 'x Electron/45', Accept: 'a' }, opts)
    expect(out['User-Agent']).toBe(CHROME_UA)
    expect(out['sec-ch-ua']).toBe(chromeHintHeaders(hints)['sec-ch-ua'])
    expect(out['sec-ch-ua-mobile']).toBe('?0')
    expect(out['sec-ch-ua-platform']).toBe('"macOS"')
    expect(out.Accept).toBe('a')
    expect(Object.keys(out).some((k) => /electron/i.test(out[k]!))).toBe(false)
  })
  it('requested high-entropy hints (Accept-CH) are overwritten to match the JS values exactly', () => {
    const req = { ...base, 'Sec-CH-UA-Full-Version-List': '"Electron";v="45"', 'sec-ch-ua-platform-version': '"1"', 'sec-ch-ua-arch': '"x"', 'sec-ch-ua-model': '"m"', 'sec-ch-ua-full-version': '"9"' }
    const out = rewriteRequestHeaders(req, opts)
    const byLower = Object.fromEntries(Object.entries(out).map(([k, v]) => [k.toLowerCase(), v]))
    expect(byLower['sec-ch-ua-full-version-list']).toBe('"Chromium";v="140.0.7339.80", "Not=A?Brand";v="24.0.0.0", "Google Chrome";v="140.0.7339.80"')
    expect(byLower['sec-ch-ua-platform-version']).toBe(`"${hints.platformVersion}"`)
    expect(byLower['sec-ch-ua-arch']).toBe(`"${hints.architecture}"`)
    expect(byLower['sec-ch-ua-model']).toBe('""')
    expect(byLower['sec-ch-ua-full-version']).toBe(`"${hints.uaFullVersion}"`)
  })
  it('compat off: nothing Google-specific', () => {
    const out = rewriteRequestHeaders(base, { ...opts, compat: false })
    expect(out['sec-ch-ua']).toBe(base['sec-ch-ua'].includes('Electron') ? undefined : base['sec-ch-ua'])
    expect(JSON.stringify(out)).not.toContain('Google Chrome')
  })
})

describe('header policy: firefox mode and other hosts', () => {
  it('firefox: Firefox UA and no client hints', () => {
    const out = rewriteRequestHeaders(base, { url: GOOGLE, compat: true, platform: 'darwin', mode: 'firefox', hints, chromeUA: CHROME_UA })
    expect(out['User-Agent']).toBe(firefoxUserAgent('darwin'))
    expect(Object.keys(out).filter((k) => /^sec-ch-ua/i.test(k))).toEqual([])
  })
  it.each(['https://www.google.com/', 'https://myaccount.google.com/', 'https://accounts.google.com.evil.com/', 'https://example.com/'])(
    'unchanged (no Google Chrome brand, no Firefox) on %s in both modes',
    (url) => {
      for (const mode of ['chrome', 'firefox'] as const) {
        const out = rewriteRequestHeaders({ ...base, 'sec-ch-ua': '"Chromium";v="140"' }, { url, compat: true, platform: 'darwin', mode, hints, chromeUA: CHROME_UA })
        expect(out['sec-ch-ua']).toBe('"Chromium";v="140"')
        expect(out['User-Agent']).toBe('x')
        expect(Object.keys(out).filter((k) => /^sec-ch-ua-(full|arch|platform-version)/i.test(k))).toEqual([])
      }
    },
  )
  it('navigator UA per mode', () => {
    const o = { compat: true, platform: 'darwin', chromeUA: CHROME_UA }
    expect(userAgentFor(GOOGLE, { ...o, mode: 'chrome' })).toBe(CHROME_UA)
    expect(userAgentFor(GOOGLE, { ...o, mode: 'firefox' })).toBe(firefoxUserAgent('darwin'))
    expect(userAgentFor('https://example.com/', { ...o, mode: 'firefox' })).toBe(CHROME_UA)
  })
})

describe('reduceChromeUA', () => {
  it('reduces to Chrome/N.0.0.0 like real Chrome, idempotently', () => {
    const full = CHROME_UA.replace('140.0.0.0', '140.0.7339.80')
    expect(reduceChromeUA(full)).toBe(CHROME_UA)
    expect(reduceChromeUA(CHROME_UA)).toBe(CHROME_UA)
  })
  it('chrome-mode headers and identity use the reduced UA; other hosts keep the UA they had', () => {
    const full = CHROME_UA.replace('140.0.0.0', '140.0.7339.80')
    const o = { compat: true, platform: 'darwin', mode: 'chrome' as const, hints, chromeUA: full }
    expect(rewriteRequestHeaders({ 'User-Agent': 'z' }, { url: GOOGLE, ...o })['User-Agent']).toBe(CHROME_UA)
    expect(userAgentFor(GOOGLE, o)).toBe(CHROME_UA)
    expect(userAgentFor('https://example.com/', o)).toBe(full)
    expect(resolveIdentity({ frameUrl: GOOGLE, ...o })!.payload.userAgent).toBe(CHROME_UA)
  })
})

describe('origin gate', () => {
  it.each(['https://accounts.google.com/v3/signin/identifier?x=1', 'https://accounts.google.com/', 'https://accounts.google.com:443/x'])('yes: %s', (u) =>
    expect(isGoogleIdentityUrl(u)).toBe(true),
  )
  it.each([
    'https://google.com/',
    'https://www.google.com/',
    'https://myaccount.google.com/',
    'https://accounts.google.com.evil.com/',
    'http://accounts.google.com/',
    'https://sub.accounts.google.com/',
    'https://evil.com/?https://accounts.google.com/',
    'https://accounts.google.com@evil.com/',
    'about:blank',
    '',
  ])('no: %s', (u) => expect(isGoogleIdentityUrl(u)).toBe(false))
})

describe('identity handler (main authority)', () => {
  const input = { frameUrl: 'https://accounts.google.com/signin', compat: true, mode: 'chrome' as const, chromeUA: CHROME_UA, hints, platform: 'darwin' }
  it('null when compat is off or the origin is wrong', () => {
    expect(resolveIdentity({ ...input, compat: false })).toBeNull()
    for (const frameUrl of ['https://myaccount.google.com/', 'http://accounts.google.com/', 'https://accounts.google.com.evil.com/', 'https://example.com/', ''])
      expect(resolveIdentity({ ...input, frameUrl }), frameUrl).toBeNull()
  })
  it('chrome: same hints as the headers, Chrome UA, window.chrome left alone', () => {
    const r = resolveIdentity(input)!
    expect(r.mode).toBe('chrome')
    expect(r.payload.userAgent).toBe(CHROME_UA)
    expect(r.payload.uaData).toEqual(hints)
    expect(r.payload.hideChrome).toBe(false)
  })
  it('firefox: Firefox UA, no userAgentData, window.chrome hidden, empty vendor', () => {
    const r = resolveIdentity({ ...input, mode: 'firefox' })!
    expect(r.payload).toMatchObject({ userAgent: firefoxUserAgent('darwin'), uaData: null, hideChrome: true, vendor: '' })
  })
})

describe('applyGoogleIdentity (serialized into the page: must be self-contained)', () => {
  it('references no module-level bindings (only globals/params)', () => {
    // eslint-disable-next-line no-new-func
    const f = new Function(`return (${applyGoogleIdentity.toString()})`)()
    expect(typeof f).toBe('function')
  })
})
