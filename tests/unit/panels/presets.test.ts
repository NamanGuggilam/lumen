import { describe, expect, it } from 'vitest'
import {
  MUSIC_PRESETS,
  PANEL_PAYLOAD_SCHEMAS,
  PANEL_STRIP_HEIGHT,
  PANEL_GRIP_PX,
  clampPanelWidth,
  musicUrl,
  normalizePanelUrl,
  webRectFor,
} from '../../../src/shared/panels'

describe('music presets', () => {
  it('maps presets to their sites', () => {
    expect(musicUrl('spotify', '')).toBe('https://open.spotify.com/')
    expect(musicUrl('youtube-music', '')).toBe('https://music.youtube.com/')
    expect(musicUrl('apple-music', '')).toBe('https://music.apple.com/')
    expect(musicUrl('soundcloud', '')).toBe('https://soundcloud.com/')
    expect(Object.keys(MUSIC_PRESETS)).toHaveLength(4)
  })
  it('custom uses the URL, falls back to spotify when empty/bad/unsafe', () => {
    expect(musicUrl('custom', 'https://radio.example.org/live')).toBe('https://radio.example.org/live')
    expect(musicUrl('custom', 'radio.example.org')).toBe('https://radio.example.org/')
    expect(musicUrl('custom', '')).toBe('https://open.spotify.com/')
    expect(musicUrl('custom', 'javascript:alert(1)')).toBe('https://open.spotify.com/')
  })
})

describe('normalizePanelUrl', () => {
  it('accepts http(s) and bare hosts only', () => {
    expect(normalizePanelUrl('example.com')).toBe('https://example.com/')
    expect(normalizePanelUrl('http://localhost:3000')).toBe('http://localhost:3000/')
    expect(normalizePanelUrl('file:///x')).toBeNull()
    expect(normalizePanelUrl('data:text/html,hi')).toBeNull()
    expect(normalizePanelUrl('two words')).toBeNull()
    expect(normalizePanelUrl('')).toBeNull()
  })
})

describe('geometry + payloads', () => {
  it('web rect sits below the strip', () => {
    // The page leaves the resize grip uncovered along the panel's inner edge.
    expect(webRectFor({ x: 10, y: 20, width: 360, height: 500 })).toEqual({
      x: 10 + PANEL_GRIP_PX,
      y: 20 + PANEL_STRIP_HEIGHT,
      width: 360 - PANEL_GRIP_PX,
      height: 500 - PANEL_STRIP_HEIGHT,
    })
    expect(webRectFor({ x: 0, y: 0, width: 360, height: 10 }).height).toBe(0)
  })
  it('clamps widths to 280..60% of the window', () => {
    expect(clampPanelWidth(100)).toBe(280)
    expect(clampPanelWidth(9999, 1000, 0.6)).toBe(600)
    expect(clampPanelWidth(400.4)).toBe(400)
  })
  it('validates payloads', () => {
    expect(PANEL_PAYLOAD_SCHEMAS['panel:select'].safeParse({ id: 'a' }).success).toBe(true)
    expect(PANEL_PAYLOAD_SCHEMAS['panel:select'].safeParse({ id: '' }).success).toBe(false)
    expect(PANEL_PAYLOAD_SCHEMAS['panel:pill'].safeParse({ action: 'explode' }).success).toBe(false)
    expect(PANEL_PAYLOAD_SCHEMAS['panel:resize'].safeParse({ width: Infinity }).success).toBe(false)
  })
})
