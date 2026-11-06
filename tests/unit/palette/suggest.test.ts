import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings } from '../../../src/shared/settings'
import { fetchSuggestions, parseSuggestions, SuggestionService, suggestUrl, type FetchLike } from '../../../src/main/palette/suggest'

const ok = (body: unknown): FetchLike => async () => ({ ok: true, json: async () => body })
const settings = (search: object = {}) => () => mergeSettings(DEFAULT_SETTINGS, { search })

describe('parseSuggestions', () => {
  it('parses OpenSearch, DDG phrase objects, odd shapes; caps at 8', () => {
    expect(parseSuggestions(['q', ['a', 'b', ' ', 'a']])).toEqual(['a', 'b'])
    expect(parseSuggestions([{ phrase: 'x' }, { phrase: 'y' }, { nope: 1 }])).toEqual(['x', 'y'])
    expect(parseSuggestions({ suggestions: ['s'] })).toEqual(['s'])
    expect(parseSuggestions(['q', Array.from({ length: 20 }, (_, i) => `s${i}`)])).toHaveLength(8)
    for (const bad of [null, undefined, 5, 'str', {}, [], ['q', 'notarray'], ['q', [1, null, {}]]]) expect(parseSuggestions(bad)).toEqual([])
  })
})

describe('suggestUrl', () => {
  it('has the right endpoints; kagi/custom have none', () => {
    expect(suggestUrl('google', 'a b')).toBe('https://suggestqueries.google.com/complete/search?client=firefox&q=a%20b')
    expect(suggestUrl('duckduckgo', 'x')).toBe('https://duckduckgo.com/ac/?q=x&type=list')
    expect(suggestUrl('bing', 'x')).toBe('https://api.bing.com/osjson.aspx?query=x')
    expect(suggestUrl('brave', 'x')).toBe('https://search.brave.com/api/suggest?q=x')
    expect(suggestUrl('kagi', 'x')).toBeNull()
    expect(suggestUrl('custom', 'x')).toBeNull()
  })
})

describe('fetchSuggestions', () => {
  it('returns parsed results', async () => {
    expect(await fetchSuggestions('rust', 'google', ok(['rust', ['rust lang']]))).toEqual(['rust lang'])
  })
  it('never throws: network error, bad status, bad json, no endpoint', async () => {
    expect(await fetchSuggestions('x', 'google', async () => { throw new Error('net') })).toEqual([])
    expect(await fetchSuggestions('x', 'google', async () => ({ ok: false, json: async () => ['x', ['y']] }))).toEqual([])
    expect(await fetchSuggestions('x', 'google', async () => ({ ok: true, json: async () => { throw new Error('bad') } }))).toEqual([])
    let called = false
    expect(await fetchSuggestions('x', 'kagi', async () => { called = true; return { ok: true, json: async () => [] } })).toEqual([])
    expect(called).toBe(false)
  })
  it('times out and honours an abort signal even if fetch ignores it', async () => {
    const hang: FetchLike = () => new Promise(() => undefined)
    expect(await fetchSuggestions('x', 'google', hang, undefined, 20)).toEqual([])
    const ac = new AbortController()
    const p = fetchSuggestions('x', 'google', hang, ac.signal, 10_000)
    ac.abort()
    expect(await p).toEqual([])
  })
})

describe('SuggestionService', () => {
  it('cancels the previous in-flight request when a new query arrives', async () => {
    const signals: AbortSignal[] = []
    const fetchFn: FetchLike = (url, init) => {
      signals.push(init!.signal!)
      if (url.endsWith('first')) return new Promise(() => undefined)
      return Promise.resolve({ ok: true, json: async () => ['second', ['second result']] })
    }
    const svc = new SuggestionService({ fetch: fetchFn, settings: settings() })
    const first = svc.suggest('first')
    await Promise.resolve()
    const second = await svc.suggest('second')
    expect(signals[0]!.aborted).toBe(true)
    expect(await first).toEqual([])
    expect(second).toEqual(['second result'])
  })
  it('honours settings.search.suggestions = false', async () => {
    let calls = 0
    const svc = new SuggestionService({ fetch: async () => { calls++; return { ok: true, json: async () => ['q', ['a']] } }, settings: settings({ suggestions: false }) })
    expect(await svc.suggest('hello')).toEqual([])
    expect(calls).toBe(0)
  })
  it('skips empty and URL-like queries; uses configured engine', async () => {
    const urls: string[] = []
    const svc = new SuggestionService({ fetch: async (u) => { urls.push(u); return { ok: true, json: async () => ['q', ['a']] } }, settings: settings({ engine: 'duckduckgo' }) })
    expect(await svc.suggest('   ')).toEqual([])
    expect(await svc.suggest('github.com/foo')).toEqual([])
    expect(urls).toEqual([])
    expect(await svc.suggest('hello world')).toEqual(['a'])
    expect(urls[0]).toContain('duckduckgo.com/ac/?q=hello%20world')
  })
})
