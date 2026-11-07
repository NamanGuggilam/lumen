import { describe, expect, it } from 'vitest'
import { NowPlayingHub } from '../../../src/main/media/nowPlayingHub'

describe('NowPlayingHub audible fill-in (players the preload cannot see, e.g. Spotify web)', () => {
  const src = { kind: 'panel' as const, id: 'p1' }
  it('a silent report + audible view = playing, with the page title', () => {
    const h = new NowPlayingHub()
    h.report(src, { title: '', artist: '', album: '', artworkUrl: '', playbackState: 'none' }, 'Spotify')
    expect(h.current()).toBeNull()
    h.setAudible(src, true, 'Spotify – Web Player')
    expect(h.current()).toMatchObject({ playbackState: 'playing', title: 'Spotify – Web Player', source: src })
    h.setAudible(src, false)
    expect(h.current()).toBeNull()
  })
  it('metadata without playbackState + audible = playing with the real track title', () => {
    const h = new NowPlayingHub()
    h.report(src, { title: 'Song', artist: 'Band', album: '', artworkUrl: '', playbackState: 'none' })
    h.setAudible(src, true, 'Spotify')
    expect(h.current()).toMatchObject({ title: 'Song', artist: 'Band', playbackState: 'playing' })
    h.setAudible(src, false)
    expect(h.current()).toMatchObject({ title: 'Song', playbackState: 'none' })
  })
  it('remove clears audible state too', () => {
    const h = new NowPlayingHub()
    h.setAudible(src, true, 'X')
    h.remove(src)
    expect(h.current()).toBeNull()
  })
})
