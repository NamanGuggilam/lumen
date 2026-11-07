import { describe, expect, it } from 'vitest'
import { addReadLater, READ_LATER_LIMIT, removeReadLater, sanitizeReadLater } from '../../src/shared/readLater'

describe('read later list', () => {
  it('appends new pages at the end; a saved URL is refreshed in place', () => {
    let l = addReadLater([], { url: 'https://a.test/', title: 'A' }, { id: '1', now: 1 })
    l = addReadLater(l, { url: 'https://b.test/', title: 'B' }, { id: '2', now: 2 })
    expect(l.map((x) => x.id)).toEqual(['1', '2'])
    l = addReadLater(l, { url: 'https://a.test/', title: 'A new', faviconUrl: 'https://a.test/f.ico' }, { id: '3', now: 3 })
    expect(l.map((x) => [x.id, x.title])).toEqual([['1', 'A new'], ['2', 'B']])
    expect(l[0]!.faviconUrl).toBe('https://a.test/f.ico')
  })
  it('only saves web pages; titles fall back to the URL', () => {
    expect(addReadLater([], { url: 'lumen://settings' }, { id: '1', now: 1 })).toEqual([])
    expect(addReadLater([], { url: 'data:text/html,x' }, { id: '1', now: 1 })).toEqual([])
    expect(addReadLater([], { url: 'https://x.test/', title: '  ' }, { id: '1', now: 1 })[0]!.title).toBe('https://x.test/')
  })
  it('removes by id, caps the size, repairs stored data', () => {
    const l = addReadLater([], { url: 'https://a.test/' }, { id: '1', now: 1 })
    expect(removeReadLater(l, '1')).toEqual([])
    let big: ReturnType<typeof addReadLater> = []
    for (let i = 0; i < READ_LATER_LIMIT + 5; i++) big = addReadLater(big, { url: `https://p${i}.test/` }, { id: String(i), now: i })
    expect(big).toHaveLength(READ_LATER_LIMIT)
    expect(big[0]!.id).toBe('5')
    expect(sanitizeReadLater('nope')).toEqual([])
    expect(sanitizeReadLater([{ id: 'a', url: 'https://ok.test/' }, { id: 'b', url: 'javascript:x' }, null])).toEqual([{ id: 'a', url: 'https://ok.test/', title: 'https://ok.test/', addedAt: 0 }])
  })
})
