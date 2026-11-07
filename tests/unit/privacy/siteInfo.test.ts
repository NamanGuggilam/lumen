import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { beforeEach, describe, expect, it } from 'vitest'
import { ContentBlocker, type RequestDetails } from '../../../src/main/privacy/contentBlocker'
import { PageBlockCounter, buildSiteInfo, withBlocking } from '../../../src/main/privacy/siteInfo'

describe('PageBlockCounter', () => {
  it('counts per webContents and resets', () => {
    const c = new PageBlockCounter()
    c.increment(1)
    c.increment(1)
    c.increment(2)
    expect([c.get(1), c.get(2), c.get(3)]).toEqual([2, 1, 0])
    c.reset(1)
    expect(c.get(1)).toBe(0)
    expect(c.get(2)).toBe(1)
  })
  it('stays bounded', () => {
    const c = new PageBlockCounter(3)
    for (let i = 1; i <= 5; i++) c.increment(i)
    expect(c.get(1)).toBe(0)
    expect(c.get(5)).toBe(1)
  })
})

describe('per-tab counts in ContentBlocker', () => {
  const engine = () => ElectronBlocker.parse('||ads.example.net^', { loadCosmeticFilters: false, loadCSPFilters: false })
  const req = (wc: number, extra: Partial<RequestDetails> = {}): RequestDetails => ({
    id: 1,
    url: 'https://ads.example.net/x.js',
    resourceType: 'script',
    referrer: '',
    webContentsId: wc,
    webContents: { getURL: () => 'https://site.com/' },
    ...extra,
  })
  let b: ContentBlocker
  beforeEach(() => {
    b = new ContentBlocker({ cacheDir: '/nonexistent' })
    b.useEngine(engine())
  })

  it('counts separately per tab and resets on a main-frame load', () => {
    b.decide(req(1))
    b.decide(req(1))
    b.decide(req(2))
    expect([b.blockedOnPage(1), b.blockedOnPage(2)]).toEqual([2, 1])
    expect(b.status().blockedTotal).toBe(3)
    b.decide(req(1, { resourceType: 'mainFrame', url: 'https://site.com/next' }))
    expect([b.blockedOnPage(1), b.blockedOnPage(2)]).toEqual([0, 1])
    expect(b.status().blockedTotal).toBe(3) // the lifetime total is unaffected
  })

  it('does not count passed requests or excepted sites', () => {
    b.setExceptions(['site.com'])
    b.decide(req(1))
    expect(b.blockedOnPage(1)).toBe(0)
    b.setExceptions([])
    b.decide(req(1, { url: 'https://site.com/app.js' }))
    expect(b.blockedOnPage(1)).toBe(0)
  })
})

describe('buildSiteInfo', () => {
  const base = { blocked: 4, adblockEnabled: true, exceptions: [] as string[] }
  it('reports host, security and allowance', () => {
    expect(buildSiteInfo({ ...base, url: 'https://Shop.Example.com/a?b=1' })).toEqual({
      supported: true, host: 'shop.example.com', secure: true, blocked: 4, adblockEnabled: true, allowed: false,
    })
    expect(buildSiteInfo({ ...base, url: 'http://example.com/' }).secure).toBe(false)
    expect(buildSiteInfo({ ...base, url: 'https://shop.example.com/', exceptions: ['example.com'] }).allowed).toBe(true)
  })
  it('is unsupported for non-web pages', () => {
    for (const url of ['', 'lumen://settings', 'data:text/html,hi', 'about:blank', 'not a url'])
      expect(buildSiteInfo({ ...base, url })).toMatchObject({ supported: false, blocked: 0, allowed: false })
  })
})

describe('withBlocking', () => {
  it('allowing adds the host once', () => {
    expect(withBlocking([], 'a.com', false)).toEqual(['a.com'])
    expect(withBlocking(['a.com'], 'A.com', false)).toEqual(['a.com'])
  })
  it('blocking removes the host and covering parents, keeps the rest', () => {
    expect(withBlocking(['a.com', 'b.com'], 'a.com', true)).toEqual(['b.com'])
    expect(withBlocking(['a.com', 'b.com'], 'www.a.com', true)).toEqual(['b.com'])
    expect(withBlocking(['www.a.com'], 'a.com', true)).toEqual(['www.a.com']) // a child entry does not cover the parent
  })
  it('ignores unusable hosts', () => {
    expect(withBlocking(['a.com'], '', false)).toEqual(['a.com'])
  })
})
