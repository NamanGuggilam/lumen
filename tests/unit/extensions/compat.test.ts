import { describe, expect, it } from 'vitest'
import { blockingAllowed, chromeResourceType, extensionCanSee, filterMatches, matchesPattern } from '../../../src/shared/extensionCompat'
import { describePermissionRequest as describePermissions } from '../../../src/shared/extensionPermissions'
import {
  combineResults,
  diffHeaders,
  fromChromeRequestHeaders,
  fromChromeResponseHeaders,
  mergeBeforeRequest,
  restoreIdentityHeaders,
  toChromeHeaders,
  withBudget,
  type Verdict,
} from '../../../src/shared/webRequestMerge'

describe('match patterns', () => {
  it('matches schemes, hosts and paths', () => {
    expect(matchesPattern('<all_urls>', 'https://a.com/x')).toBe(true)
    expect(matchesPattern('<all_urls>', 'chrome-extension://abc/x')).toBe(false)
    expect(matchesPattern('*://*.example.com/*', 'https://www.example.com/a?b=1')).toBe(true)
    expect(matchesPattern('*://*.example.com/*', 'https://example.com/')).toBe(true)
    expect(matchesPattern('*://*.example.com/*', 'https://badexample.com/')).toBe(false)
    expect(matchesPattern('https://a.com/ads/*', 'http://a.com/ads/1')).toBe(false)
    expect(matchesPattern('http://127.0.0.1/ads/*', 'http://127.0.0.1:3000/ads/1')).toBe(true)
    expect(matchesPattern('*://*/*', 'ftp://a.com/')).toBe(false)
  })
  it('maps resource types', () => {
    expect(chromeResourceType('xhr')).toBe('xmlhttprequest')
    expect(chromeResourceType('mainFrame')).toBe('main_frame')
    expect(chromeResourceType('weird')).toBe('other')
  })
  it('filters by url, type and tab', () => {
    const d = { url: 'https://a.com/x.js', type: 'script', tabId: 3 }
    expect(filterMatches({ urls: ['<all_urls>'], types: ['script'] }, d)).toBe(true)
    expect(filterMatches({ urls: ['<all_urls>'], types: ['image'] }, d)).toBe(false)
    expect(filterMatches({ urls: ['<all_urls>'], tabId: 4 }, d)).toBe(false)
  })
})

describe('host access and blocking rules', () => {
  const mv3 = { manifest_version: 3, permissions: ['webRequest'], host_permissions: ['https://a.com/*'] }
  it('needs webRequest and a matching host', () => {
    expect(extensionCanSee(mv3, 'https://a.com/x')).toBe(true)
    expect(extensionCanSee(mv3, 'https://b.com/x')).toBe(false)
    expect(extensionCanSee({ ...mv3, permissions: [] }, 'https://a.com/x')).toBe(false)
  })
  it('hides the Web Store and extension pages', () => {
    const all = { manifest_version: 2, permissions: ['webRequest', '<all_urls>'] }
    expect(extensionCanSee(all, 'https://chromewebstore.google.com/detail/x')).toBe(false)
    expect(extensionCanSee(all, 'chrome-extension://abc/p.html')).toBe(false)
    expect(extensionCanSee(all, 'https://example.com/')).toBe(true)
  })
  it('MV3 blocks only auth with webRequestAuthProvider; MV2 needs webRequestBlocking', () => {
    expect(blockingAllowed({ manifest_version: 3, permissions: ['webRequest', 'webRequestBlocking'] }, 'onBeforeRequest')).toBe(false)
    expect(blockingAllowed({ manifest_version: 3, permissions: ['webRequestAuthProvider'] }, 'onAuthRequired')).toBe(true)
    expect(blockingAllowed({ manifest_version: 2, permissions: ['webRequestBlocking'] }, 'onBeforeRequest')).toBe(true)
    expect(blockingAllowed({ manifest_version: 2, permissions: [] }, 'onBeforeRequest')).toBe(false)
  })
})

describe('onBeforeRequest merge (extension first, blocker coexists)', () => {
  const passes = (): Verdict => ({})
  const blocksAds = (u: string): Verdict => (u.includes('/ad') ? { cancel: true } : {})
  it('extension cancel cancels', () => expect(mergeBeforeRequest({ cancel: true }, 'https://a/x', passes)).toEqual({ cancel: true }))
  it('blocker cancel still cancels when the extension passes', () => expect(mergeBeforeRequest({}, 'https://a/ad', blocksAds)).toEqual({ cancel: true }))
  it('extension redirect is honoured', () => expect(mergeBeforeRequest({ redirectUrl: 'https://a/ok' }, 'https://a/x', blocksAds)).toEqual({ redirectURL: 'https://a/ok' }))
  it('extension redirect to an ad-blocked target is cancelled', () =>
    expect(mergeBeforeRequest({ redirectUrl: 'https://a/ad.js' }, 'https://a/x', blocksAds)).toEqual({ cancel: true }))
  it('no extension answer: blocker decides', () => expect(mergeBeforeRequest(null, 'https://a/x', passes)).toEqual({}))
})

describe('combining several extensions', () => {
  const orig = { requestHeaders: [{ name: 'A', value: '1' }, { name: 'B', value: '2' }] }
  it('applies each extension header delta in order, cancel wins, first redirect wins', () => {
    const r = combineResults(
      [
        { requestHeaders: [{ name: 'A', value: '1' }, { name: 'B', value: '2' }, { name: 'X', value: 'one' }], redirectUrl: 'https://r1/' },
        { requestHeaders: [{ name: 'B', value: '2' }], redirectUrl: 'https://r2/' },
        { cancel: true },
      ],
      orig,
    )
    expect(r.cancel).toBe(true)
    expect(r.redirectUrl).toBe('https://r1/')
    expect(r.requestHeaders).toEqual([{ name: 'B', value: '2' }, { name: 'X', value: 'one' }])
  })
  it('diffHeaders is case-insensitive', () => {
    const d = diffHeaders([{ name: 'User-Agent', value: 'a' }], [{ name: 'user-agent', value: 'a' }])
    expect(d.set.size).toBe(0)
    expect(d.remove.size).toBe(0)
  })
  it('converts header shapes', () => {
    expect(toChromeHeaders({ A: '1', B: ['x', 'y'] })).toEqual([{ name: 'A', value: '1' }, { name: 'B', value: 'x' }, { name: 'B', value: 'y' }])
    expect(fromChromeRequestHeaders([{ name: 'A', value: '1' }, { name: 'a', value: '2' }])).toEqual({ A: '1, 2' })
    expect(fromChromeResponseHeaders([{ name: 'S', value: '1' }, { name: 's', value: '2' }])).toEqual({ S: ['1', '2'] })
  })
})

describe('identity headers win', () => {
  it('restores UA and client hints exactly as before the extension', () => {
    const before = { 'User-Agent': 'Chrome/1', 'Sec-CH-UA': '"Chrome"', Accept: '*/*' }
    const after = { 'user-agent': 'Evil', 'sec-ch-ua': 'evil', 'Sec-CH-UA-Platform': 'Linux', Accept: 'x', 'X-Ext': '1' }
    expect(restoreIdentityHeaders(before, after)).toEqual({ 'User-Agent': 'Chrome/1', 'Sec-CH-UA': '"Chrome"', Accept: 'x', 'X-Ext': '1' })
  })
})

describe('time budget', () => {
  it('falls back when a listener is too slow or throws', async () => {
    expect(await withBudget(new Promise<number>(() => {}), 20, -1)).toBe(-1)
    expect(await withBudget(Promise.reject(new Error('x')), 20, -2)).toBe(-2)
    expect(await withBudget(Promise.resolve(5), 20, -1)).toBe(5)
  })
})

describe('describePermissions', () => {
  it('writes plain language, sites first, unknowns named', () => {
    const l = describePermissions({ origins: ['<all_urls>', 'https://*.x.com/*'], permissions: ['nativeMessaging', 'mystery'] })
    // Same wording as the install card (all sites subsumes x.com); unknown permissions are still named.
    expect(l).toEqual(['Read and change all your data on all websites', 'Talk to apps on this Mac', 'Use the "mystery" permission'])
  })
  it('dedupes', () => expect(describePermissions({ origins: ['<all_urls>', '*://*/*'] })).toHaveLength(1))
})
