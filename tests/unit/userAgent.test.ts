import { describe, expect, it } from 'vitest'
import {
  cleanUserAgent,
  firefoxUserAgent,
  FIREFOX_VERSION,
  isGoogleSignInUrl,
  rewriteRequestHeaders,
  userAgentFor,
} from '../../src/main/compat/userAgent'

const ELECTRON_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Lumen/0.1.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36'
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.75 Safari/537.36'

describe('cleanUserAgent', () => {
  it('strips Electron and app tokens, leaving a normal Chrome UA', () => {
    expect(cleanUserAgent(ELECTRON_UA)).toBe(CHROME_UA)
    expect(cleanUserAgent(ELECTRON_UA)).not.toMatch(/electron|lumen/i)
  })
  it('is case-insensitive for the app name and idempotent', () => {
    expect(cleanUserAgent(CHROME_UA.replace('Chrome/', 'lumen/9 Chrome/'))).toBe(CHROME_UA)
    expect(cleanUserAgent(CHROME_UA)).toBe(CHROME_UA)
  })
})

describe('firefoxUserAgent', () => {
  it('matches real Firefox strings per platform', () => {
    expect(firefoxUserAgent('darwin')).toBe(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:${FIREFOX_VERSION}) Gecko/20100101 Firefox/${FIREFOX_VERSION}`)
    expect(firefoxUserAgent('win32')).toContain('Windows NT 10.0; Win64; x64')
    expect(firefoxUserAgent('linux')).toContain('X11; Linux x86_64')
    expect(firefoxUserAgent('darwin')).not.toMatch(/chrome|electron|applewebkit/i)
  })
})

describe('isGoogleSignInUrl', () => {
  it.each([
    'https://accounts.google.com/',
    'https://accounts.google.com/v3/signin/identifier?continue=x',
    'https://accounts.google.com/ServiceLogin?service=mail',
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=x',
  ])('yes: %s', (u) => expect(isGoogleSignInUrl(u)).toBe(true))
  it.each([
    'https://mail.google.com/',
    'https://www.google.com/search?q=accounts.google.com',
    'https://accounts.google.com.evil.example/',
    'https://evil.example/accounts.google.com',
    'https://myaccounts.google.com/',
    'chrome://accounts.google.com',
    'not a url',
  ])('no: %s', (u) => expect(isGoogleSignInUrl(u)).toBe(false))
})

describe('rewriteRequestHeaders', () => {
  const headers = {
    'User-Agent': ELECTRON_UA,
    'sec-ch-ua': '"Chromium";v="156", "Not:A-Brand";v="8"',
    'sec-ch-ua-mobile': '?0',
    'Sec-CH-UA-Platform': '"macOS"',
    Accept: 'text/html',
  }
  it('Google sign-in + compat: Firefox UA and no client hints; other headers kept', () => {
    const out = rewriteRequestHeaders(headers, { url: 'https://accounts.google.com/signin', compat: true, platform: 'darwin' })
    expect(out['User-Agent']).toBe(firefoxUserAgent('darwin'))
    expect(Object.keys(out).filter((k) => /sec-ch-ua/i.test(k))).toEqual([])
    expect(out.Accept).toBe('text/html')
  })
  it('compat off: Google gets the normal clean Chrome UA and its hints', () => {
    const out = rewriteRequestHeaders(headers, { url: 'https://accounts.google.com/signin', compat: false, platform: 'darwin' })
    expect(out['User-Agent']).toBe(CHROME_UA)
    expect(out['sec-ch-ua']).toBe(headers['sec-ch-ua'])
  })
  it('other sites: clean Chrome UA; client hints kept unless they mention Electron', () => {
    const out = rewriteRequestHeaders(
      { ...headers, 'sec-ch-ua-full-version-list': '"Electron";v="45", "Chromium";v="156"' },
      { url: 'https://example.com/', compat: true, platform: 'darwin' },
    )
    expect(out['User-Agent']).toBe(CHROME_UA)
    expect(out['sec-ch-ua']).toBe(headers['sec-ch-ua'])
    expect(out['sec-ch-ua-full-version-list']).toBeUndefined()
  })
  it('does not mutate its input', () => {
    const copy = { ...headers }
    rewriteRequestHeaders(headers, { url: 'https://accounts.google.com/', compat: true, platform: 'darwin' })
    expect(headers).toEqual(copy)
  })
})

describe('userAgentFor (navigator.userAgent must match the header)', () => {
  const opts = { compat: true, platform: 'darwin', chromeUA: CHROME_UA }
  it('Firefox on Google sign-in, Chrome everywhere else, Chrome when compat is off', () => {
    expect(userAgentFor('https://accounts.google.com/x', opts)).toBe(firefoxUserAgent('darwin'))
    expect(userAgentFor('https://mail.google.com/', opts)).toBe(CHROME_UA)
    expect(userAgentFor('https://accounts.google.com/x', { ...opts, compat: false })).toBe(CHROME_UA)
  })
  it('header and navigator agree for every URL', () => {
    for (const url of ['https://accounts.google.com/a', 'https://example.com/', 'https://www.google.com/']) {
      const header = rewriteRequestHeaders({ 'User-Agent': ELECTRON_UA }, { url, compat: true, platform: 'darwin' })['User-Agent']
      expect(userAgentFor(url, opts)).toBe(header)
    }
  })
})
