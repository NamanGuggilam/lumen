import { describe, expect, it, vi } from 'vitest'
import { controlMedia, siteNextKeys, type MediaTarget } from '../../../src/main/media/nextTrack'
import { EMPTY_STATE, safeArtwork, sameMediaState, shapeMediaState } from '../../../src/main/media/shape'

describe('shapeMediaState', () => {
  it('reads metadata, first artwork, and playback state', () => {
    const s = shapeMediaState(
      {
        metadata: { title: ' T ', artist: 'A', album: 'B', artwork: [{ src: 'https://x.test/1.jpg' }, { src: 'https://x.test/2.jpg' }] },
        playbackState: 'playing',
      },
      false,
    )
    expect(s).toEqual({ title: 'T', artist: 'A', album: 'B', artworkUrl: 'https://x.test/1.jpg', playbackState: 'playing' })
  })
  it('no session / no metadata gives the empty state', () => {
    expect(shapeMediaState(null, false)).toEqual(EMPTY_STATE)
    expect(shapeMediaState({ metadata: null, playbackState: 'none' }, false)).toEqual(EMPTY_STATE)
  })
  it("fills playbackState 'none' from a playing element, but never overrides 'paused'", () => {
    expect(shapeMediaState({ metadata: null, playbackState: 'none' }, true).playbackState).toBe('playing')
    expect(shapeMediaState({ metadata: null, playbackState: 'paused' }, true).playbackState).toBe('paused')
  })
  it('caps strings and rejects weird types', () => {
    const s = shapeMediaState({ metadata: { title: 'x'.repeat(999), artist: 5, album: null }, playbackState: 'weird' }, false)
    expect(s.title).toHaveLength(300)
    expect(s.artist).toBe('')
    expect(s.playbackState).toBe('none')
  })
  it('artwork must be http(s)', () => {
    expect(safeArtwork('javascript:1')).toBe('')
    expect(safeArtwork('data:image/png;base64,AA')).toBe('')
    expect(safeArtwork('https://a.test/x.png')).toBe('https://a.test/x.png')
    expect(safeArtwork(42)).toBe('')
    expect(shapeMediaState({ metadata: { artwork: [] }, playbackState: 'none' }, false).artworkUrl).toBe('')
  })
  it('sameMediaState compares every field', () => {
    const a = { ...EMPTY_STATE, title: 'x' }
    expect(sameMediaState(a, { ...a })).toBe(true)
    expect(sameMediaState(a, { ...a, playbackState: 'paused' })).toBe(false)
    expect(sameMediaState(a, { ...a, artworkUrl: 'https://z.test/' })).toBe(false)
  })
})

describe('next track', () => {
  it('has documented shortcuts for known sites', () => {
    expect(siteNextKeys('https://music.youtube.com/watch?v=1', 'darwin')).toEqual([{ keyCode: 'N', modifiers: ['shift'] }])
    expect(siteNextKeys('https://open.spotify.com/', 'darwin')![0]!.modifiers).toEqual(['meta'])
    expect(siteNextKeys('https://open.spotify.com/', 'win32')![0]!.modifiers).toEqual(['control'])
    expect(siteNextKeys('https://soundcloud.com/', 'darwin')).toBeNull()
    expect(siteNextKeys('garbage', 'darwin')).toBeNull()
  })
  const target = (url: string) => {
    const t = { url: () => url, sendControl: vi.fn(), sendKey: vi.fn() } satisfies MediaTarget
    return t
  }
  it('play/pause go to the preload only', () => {
    const t = target('https://music.youtube.com/')
    controlMedia(t, 'pause', 'darwin')
    controlMedia(t, 'play', 'darwin')
    expect(t.sendControl.mock.calls).toEqual([['pause'], ['play']])
    expect(t.sendKey).not.toHaveBeenCalled()
  })
  it('next uses the site shortcut when known, else the preload fallback', () => {
    // YouTube Music and Spotify: the preload clicks the site's own Next button.
    const yt = target('https://music.youtube.com/')
    controlMedia(yt, 'next', 'darwin')
    expect(yt.sendControl).toHaveBeenCalledWith('next')
    expect(yt.sendKey).not.toHaveBeenCalled()
    const am = target('https://music.apple.com/')
    controlMedia(am, 'next', 'darwin')
    expect(am.sendKey).toHaveBeenCalledWith({ keyCode: 'Right', modifiers: ['meta'] })
    expect(am.sendControl).not.toHaveBeenCalled()
    const sc = target('https://soundcloud.com/')
    controlMedia(sc, 'next', 'darwin')
    expect(sc.sendControl).toHaveBeenCalledWith('next')
    expect(sc.sendKey).not.toHaveBeenCalled()
  })
})

describe('site player buttons', () => {
  it('Spotify and YouTube Music are driven through their own buttons; other sites are not', async () => {
    const { hasSiteButtons, siteButtonSelector } = await import('../../../src/shared/mediaSiteButtons')
    expect(hasSiteButtons('https://open.spotify.com/collection/tracks')).toBe(true)
    expect(hasSiteButtons('https://music.youtube.com/')).toBe(true)
    expect(hasSiteButtons('https://example.com/')).toBe(false)
    expect(hasSiteButtons('not a url')).toBe(false)
    // Play and pause share the toggle; next and previous have their own.
    expect(siteButtonSelector('open.spotify.com', 'play')).toBe(siteButtonSelector('open.spotify.com', 'pause'))
    expect(new Set(['pause', 'next', 'previous'].map((a) => siteButtonSelector('open.spotify.com', a as 'pause'))).size).toBe(3)
    expect(siteButtonSelector('example.com', 'pause')).toBeNull()
  })
})
