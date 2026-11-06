import { describe, expect, it } from 'vitest'
import { displayUrl, looksLikeUrl, resolveInput } from '../../src/shared/url'

const T = 'https://s.example/?q=%s'

describe('looksLikeUrl', () => {
  it.each([
    'example.com',
    'sub.example.co.uk/path?x=1',
    'https://example.com',
    'http://localhost:5173',
    'localhost:3000/a',
    '192.168.1.1',
    '127.0.0.1:8080',
    'arxiv.org/abs/2401.00001',
    'about:blank',
    'file:///Users/me/a.html',
  ])('url: %s', (s) => expect(looksLikeUrl(s)).toBe(true))

  it.each(['kerr newman isco', 'hello', 'notes.txt', 'what is 2+2', 'mailto', 'javascript:alert(1)', 'foo:bar', ''])(
    'not url: %s',
    (s) => expect(looksLikeUrl(s)).toBe(false),
  )
})

describe('resolveInput', () => {
  it('adds https to bare hosts', () => {
    expect(resolveInput('example.com', T)).toEqual({ kind: 'url', url: 'https://example.com' })
  })
  it('uses http for localhost and IPs', () => {
    expect(resolveInput('localhost:5173', T).url).toBe('http://localhost:5173')
    expect(resolveInput('10.0.0.1', T).url).toBe('http://10.0.0.1')
  })
  it('keeps explicit schemes', () => {
    expect(resolveInput('http://example.com', T).url).toBe('http://example.com')
  })
  it('searches everything else, encoded', () => {
    expect(resolveInput('  kerr & newman ', T)).toEqual({
      kind: 'search',
      query: 'kerr & newman',
      url: 'https://s.example/?q=kerr%20%26%20newman',
    })
  })
})

describe('displayUrl', () => {
  it('strips scheme, www and root slash', () => {
    expect(displayUrl('https://www.example.com/')).toBe('example.com')
    expect(displayUrl('https://arxiv.org/abs/1?x=1')).toBe('arxiv.org/abs/1?x=1')
  })
})
