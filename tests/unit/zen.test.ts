import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings } from '../../src/shared/settings'
import { parseZenState, ZEN_DEFAULT_SITES, zenBlocks, zenHost, zenStateText } from '../../src/shared/zen'

describe('zen', () => {
  it('reads the shared state file: missing, empty or malformed means off', () => {
    expect(parseZenState('{"on": true, "since": 1765500000000}')).toEqual({ on: true, since: 1765500000000 })
    expect(parseZenState('{"on": false, "since": 5}')).toEqual({ on: false, since: 5 })
    for (const bad of [null, undefined, '', 'nope', '{"on": "yes"}', '[]', '{"on": 1}']) expect(parseZenState(bad).on).toBe(false)
    expect(parseZenState(zenStateText(true, 42))).toEqual({ on: true, since: 42 })
  })
  it('a listed site rests, with its subdomains; other sites and other kinds of address do not', () => {
    const blocks = (u: string) => zenBlocks(u, ZEN_DEFAULT_SITES)
    for (const u of ['https://www.netflix.com/browse', 'https://netflix.com', 'https://www.youtube.com/watch?v=1', 'https://m.youtube.com/', 'https://old.reddit.com/r/physics', 'https://x.com/home', 'http://twitch.tv/', 'https://www.crunchyroll.com/'])
      expect(blocks(u), u).toBe(true)
    for (const u of ['https://arxiv.org/abs/1', 'https://notnetflix.com/', 'https://netflix.com.example.org/', 'https://example.com/?next=youtube.com', 'lumen://settings', 'about:blank', 'file:///x', 'not a url'])
      expect(blocks(u), u).toBe(false)
  })
  it('YouTube Music stays: an exception is never rested, though youtube.com covers it', () => {
    expect(zenBlocks('https://music.youtube.com/watch?v=1', ZEN_DEFAULT_SITES)).toBe(false)
    expect(zenBlocks('https://music.youtube.com/', ['youtube.com'], [])).toBe(true) // without the exception it would rest
    expect(zenBlocks('https://www.youtube.com/', ['youtube.com'], ['music.youtube.com'])).toBe(true)
  })
  it('entries may be typed as addresses', () => {
    expect([zenHost('https://www.Netflix.com/browse'), zenHost(' reddit.com '), zenHost('')]).toEqual(['netflix.com', 'reddit.com', ''])
    expect(zenBlocks('https://www.netflix.com/', ['https://www.Netflix.com/browse'])).toBe(true)
  })
  it('settings: the default list, the exception and the calm window; an older profile gets them', () => {
    expect(DEFAULT_SETTINGS.zen).toEqual({ sites: ZEN_DEFAULT_SITES, exceptions: ['music.youtube.com'], hideChrome: true })
    expect(loadSettings({ version: 43 }).zen.sites).toContain('netflix.com')
    expect(loadSettings({ version: 44, zen: { sites: ['example.com'], hideChrome: false } }).zen).toEqual({ sites: ['example.com'], exceptions: ['music.youtube.com'], hideChrome: false })
  })
})
