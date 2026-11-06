import { describe, expect, it, vi } from 'vitest'
import { NowPlayingHub } from '../../../src/main/media/nowPlayingHub'
import { registerMediaIpc } from '../../../src/main/media/mediaIpc'

const tab = (id: string) => ({ kind: 'tab' as const, id })
const panel = (id: string) => ({ kind: 'panel' as const, id })
const playing = (title: string, extra: object = {}) => ({ title, playbackState: 'playing', ...extra })
const paused = (title: string) => ({ title, playbackState: 'paused' })

describe('NowPlayingHub', () => {
  it('is empty at first', () => {
    expect(new NowPlayingHub().current()).toBeNull()
  })

  it('reports a single source', () => {
    const h = new NowPlayingHub()
    h.report(panel('m'), playing('Song', { artist: 'Band', album: 'LP', artworkUrl: 'https://x.test/a.jpg' }))
    expect(h.current()).toEqual({
      source: panel('m'),
      title: 'Song',
      artist: 'Band',
      album: 'LP',
      artworkUrl: 'https://x.test/a.jpg',
      playbackState: 'playing',
    })
  })

  it('most recently started playing wins', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(panel('m'), playing('B'))
    expect(h.current()!.title).toBe('B')
    h.report(tab('1'), playing('A (new track)')) // still playing, not a restart
    expect(h.current()!.title).toBe('B')
  })

  it('a playing source beats a paused one regardless of order', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(panel('m'), playing('B'))
    h.report(panel('m'), paused('B'))
    expect(h.current()!.title).toBe('A')
  })

  it('paused sources stay until another plays; latest-touched paused wins', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(tab('1'), paused('A'))
    expect(h.current()).toMatchObject({ title: 'A', playbackState: 'paused' })
    h.report(panel('m'), playing('B'))
    h.report(panel('m'), paused('B'))
    expect(h.current()!.title).toBe('B')
    h.report(tab('1'), playing('A'))
    expect(h.current()!.title).toBe('A')
  })

  it('resuming makes a source the newest', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(tab('2'), playing('B'))
    h.report(tab('1'), paused('A'))
    h.report(tab('1'), playing('A'))
    expect(h.current()!.title).toBe('A')
  })

  it('removes sources when their view closes', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(panel('m'), playing('B'))
    h.remove(panel('m'))
    expect(h.current()!.title).toBe('A')
    h.remove(tab('1'))
    expect(h.current()).toBeNull()
    h.remove(tab('nope')) // harmless
  })

  it('removeWhere drops a group', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(tab('2'), playing('B'))
    h.removeWhere((s) => s.kind === 'tab')
    expect(h.current()).toBeNull()
  })

  it("'none' with no title clears the source; 'none' with a title is kept", () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), playing('A'))
    h.report(tab('1'), { playbackState: 'none' })
    expect(h.current()).toBeNull()
    h.report(tab('1'), { title: 'Lingering', playbackState: 'none' })
    expect(h.current()).toMatchObject({ title: 'Lingering', playbackState: 'none' })
  })

  it('uses the fallback title when the page sets no metadata', () => {
    const h = new NowPlayingHub()
    h.report(tab('1'), { playbackState: 'playing' }, 'Some Video - Site')
    expect(h.current()!.title).toBe('Some Video - Site')
  })

  describe('validation', () => {
    it('rejects non-objects and bad playback states', () => {
      const h = new NowPlayingHub()
      expect(h.report(tab('1'), null)).toBe(false)
      expect(h.report(tab('1'), 'x')).toBe(false)
      expect(h.report(tab('1'), { title: 'x', playbackState: 'exploding' })).toBe(false)
      expect(h.report(tab('1'), { title: 'x' })).toBe(false)
      expect(h.current()).toBeNull()
    })
    it('truncates over-long strings', () => {
      const h = new NowPlayingHub()
      h.report(tab('1'), playing('x'.repeat(5000), { artist: 'y'.repeat(5000) }))
      expect(h.current()!.title).toHaveLength(300)
      expect(h.current()!.artist).toHaveLength(300)
    })
    it('drops non-http artwork instead of failing the report', () => {
      for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///etc/passwd', 'not a url', 'blob:https://x/1']) {
        const h = new NowPlayingHub()
        expect(h.report(tab('1'), playing('A', { artworkUrl: bad }))).toBe(true)
        expect(h.current()!.artworkUrl).toBeUndefined()
      }
    })
    it('drops over-long artwork URLs', () => {
      const h = new NowPlayingHub()
      h.report(tab('1'), playing('A', { artworkUrl: 'https://x.test/' + 'a'.repeat(3000) }))
      expect(h.current()!.artworkUrl).toBeUndefined()
    })
    it('strips unknown fields', () => {
      const h = new NowPlayingHub()
      h.report(tab('1'), playing('A', { cookie: 'secret', html: '<b>' }))
      expect(Object.keys(h.current()!).sort()).toEqual(['playbackState', 'source', 'title'])
    })
    it('ignores non-string text fields', () => {
      const h = new NowPlayingHub()
      h.report(tab('1'), playing('A', { artist: 42, album: { a: 1 } }))
      expect(h.current()!.artist).toBeUndefined()
      expect(h.current()!.album).toBeUndefined()
    })
  })

  describe('subscribe', () => {
    it('notifies only when the aggregate changes', () => {
      const h = new NowPlayingHub()
      const cb = vi.fn()
      h.subscribe(cb)
      h.report(tab('1'), playing('A'))
      h.report(tab('1'), playing('A')) // identical
      expect(cb).toHaveBeenCalledTimes(1)
      h.report(tab('1'), playing('A2'))
      expect(cb).toHaveBeenCalledTimes(2)
      h.remove(tab('1'))
      expect(cb).toHaveBeenLastCalledWith(null)
    })
    it('unsubscribe works', () => {
      const h = new NowPlayingHub()
      const cb = vi.fn()
      h.subscribe(cb)()
      h.report(tab('1'), playing('A'))
      expect(cb).not.toHaveBeenCalled()
    })
  })
})

describe('registerMediaIpc', () => {
  it('routes known senders to the hub and ignores unknown ones', () => {
    const h = new NowPlayingHub()
    let listener: (e: { sender: { id: number } }, p: unknown) => void = () => {}
    registerMediaIpc({ on: (_c, l) => (listener = l) }, h, (id) => (id === 7 ? { source: tab('t'), title: 'Page' } : null))
    listener({ sender: { id: 8 } }, playing('X'))
    expect(h.current()).toBeNull()
    listener({ sender: { id: 7 } }, { playbackState: 'playing' })
    expect(h.current()).toMatchObject({ source: tab('t'), title: 'Page' })
  })
})
