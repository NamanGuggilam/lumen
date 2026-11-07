import { describe, expect, it, vi } from 'vitest'
import { chromeHints, chromeHintHeaders } from '../../src/main/compat/clientHints'
import { AcceptChStore, isPotentiallyTrustworthy, parseAcceptCH, withChromeHints } from '../../src/main/compat/hintsPolicy'
import { cdpUserAgentMetadata } from '../../src/main/compat/uaOverride'
import { resolveIdentity } from '../../src/main/compat/identity'

const hints = chromeHints({ chromeVersion: '156.0.8078.75', platform: 'darwin', arch: 'arm64', platformVersion: '27.0.1' })
const all = chromeHintHeaders(hints)

describe('parseAcceptCH', () => {
  it('keeps only the UA high-entropy hints, case-insensitive, deduped', () => {
    expect(parseAcceptCH('Sec-CH-UA-Arch, sec-ch-ua-model, Viewport-Width, sec-ch-ua-arch, Sec-CH-UA')).toEqual(['sec-ch-ua-arch', 'sec-ch-ua-model'])
    expect(parseAcceptCH(['Sec-CH-UA-Full-Version-List', 'Sec-CH-UA-WoW64'])).toEqual(['sec-ch-ua-full-version-list', 'sec-ch-ua-wow64'])
    expect(parseAcceptCH(undefined)).toEqual([])
  })
})

describe('isPotentiallyTrustworthy', () => {
  it('https and loopback http only', () => {
    expect(isPotentiallyTrustworthy('https://a.example/')).toBe(true)
    expect(isPotentiallyTrustworthy('http://localhost:3000/')).toBe(true)
    expect(isPotentiallyTrustworthy('http://127.0.0.1:9/')).toBe(true)
    expect(isPotentiallyTrustworthy('http://a.example/')).toBe(false)
    expect(isPotentiallyTrustworthy('data:text/html,x')).toBe(false)
  })
})

describe('AcceptChStore', () => {
  const ach = (v: string) => ({ 'Accept-CH': [v] })
  it('remembers per origin from top-level responses and replaces on the next Accept-CH', () => {
    const s = new AcceptChStore()
    s.recordResponse('https://g.example/x', ach('Sec-CH-UA-Arch, Sec-CH-UA-Model'))
    expect(s.forRequest('https://g.example/next', null, true)).toEqual(['sec-ch-ua-arch', 'sec-ch-ua-model'])
    s.recordResponse('https://g.example/', ach('Sec-CH-UA-Bitness'))
    expect(s.forRequest('https://g.example/', null, true)).toEqual(['sec-ch-ua-bitness'])
    s.recordResponse('https://g.example/', { 'accept-ch': [''] })
    expect(s.forRequest('https://g.example/', null, true)).toEqual([])
  })
  it('ignores insecure origins and responses without Accept-CH', () => {
    const s = new AcceptChStore()
    s.recordResponse('http://insecure.example/', ach('Sec-CH-UA-Arch'))
    expect(s.forRequest('http://insecure.example/', null, true)).toEqual([])
    s.recordResponse('https://g.example/', ach('Sec-CH-UA-Arch'))
    s.recordResponse('https://g.example/', { 'Content-Type': ['text/html'] })
    expect(s.forRequest('https://g.example/', null, true)).toEqual(['sec-ch-ua-arch'])
  })
  it('delegates to same-origin subresources only', () => {
    const s = new AcceptChStore()
    s.recordResponse('https://g.example/', ach('Sec-CH-UA-Arch'))
    expect(s.forRequest('https://g.example/api', 'https://g.example/page', false)).toEqual(['sec-ch-ua-arch'])
    expect(s.forRequest('https://cdn.example/x.js', 'https://g.example/page', false)).toEqual([])
    expect(s.forRequest('https://g.example/api', 'https://other.example/', false)).toEqual([]) // embedded elsewhere
    expect(s.forRequest('https://g.example/api', null, false)).toEqual([])
  })
  it('persists through onChange only when something changed, and sanitizes what it loads', () => {
    const save = vi.fn()
    const s = new AcceptChStore({ 'https://g.example': ['sec-ch-ua-arch', 'bogus'], 'not a url': ['sec-ch-ua-arch'], 'https://x.example/path': ['sec-ch-ua-arch'] }, save)
    expect(s.toJSON()).toEqual({ 'https://g.example': ['sec-ch-ua-arch'] })
    s.recordResponse('https://g.example/', ach('Sec-CH-UA-Arch'))
    expect(save).not.toHaveBeenCalled()
    s.recordResponse('https://g.example/', ach('Sec-CH-UA-Model'))
    expect(save).toHaveBeenLastCalledWith({ 'https://g.example': ['sec-ch-ua-model'] })
    s.clear()
    expect(save).toHaveBeenLastCalledWith({})
  })
})

describe('withChromeHints', () => {
  it('replaces whatever Chromium sent with the canonical low-entropy set, plus requested high-entropy', () => {
    const out = withChromeHints({ 'User-Agent': 'UA', 'sec-ch-ua': '"Chromium";v="156"', 'Sec-CH-UA-Arch': '"x86"', Accept: '*/*' }, 'https://g.example/', hints, ['sec-ch-ua-arch'])
    expect(out).toEqual({
      'User-Agent': 'UA',
      Accept: '*/*',
      'sec-ch-ua': all['sec-ch-ua'],
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      'sec-ch-ua-arch': '"arm"',
    })
    expect(out['sec-ch-ua']).toContain('"Google Chrome";v="156"')
  })
  it('leaves non-http(s) requests alone', () => {
    const h = { 'sec-ch-ua': 'x' }
    expect(withChromeHints(h, 'chrome-extension://abc/x', hints, [])).toBe(h)
  })
})

describe('cdpUserAgentMetadata', () => {
  it('maps the same payload the headers use', () => {
    const m = cdpUserAgentMetadata(hints) as any
    expect(m.brands).toEqual(hints.brands)
    expect(m.fullVersionList).toEqual(hints.fullVersionList)
    expect(m).toMatchObject({ platform: 'macOS', platformVersion: '27.0.1', architecture: 'arm', bitness: '64', mobile: false, model: '', wow64: false, fullVersion: '156.0.8078.75' })
  })
})

describe('resolveIdentity with the native Chrome identity', () => {
  const base = { frameUrl: 'https://accounts.google.com/signin', compat: true, chromeUA: 'Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36', hints, platform: 'darwin' }
  it('injects nothing in Chrome mode (native NavigatorUAData is already right)', () => {
    expect(resolveIdentity({ ...base, mode: 'chrome', nativeChrome: true })).toBeNull()
    expect(resolveIdentity({ ...base, mode: 'chrome', nativeChrome: false })?.mode).toBe('chrome')
  })
  it('still injects Firefox mode', () => {
    expect(resolveIdentity({ ...base, mode: 'firefox', nativeChrome: true })?.mode).toBe('firefox')
  })
})
