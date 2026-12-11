import { describe, expect, it } from 'vitest'
import { DEFAULT_SHORTCUTS } from '../../src/shared/commands'
import { DEFAULT_SETTINGS, loadSettings, mergeSettings, SETTINGS_VERSION } from '../../src/shared/settings'

describe('settings schema', () => {
  it('has the agreed defaults', () => {
    expect(DEFAULT_SETTINGS.version).toBe(SETTINGS_VERSION)
    expect(DEFAULT_SETTINGS.archive).toEqual({ keepDays: 30 })
    // Idle tabs are never archived or put to sleep: those settings are gone.
    expect(DEFAULT_SETTINGS.tabs).not.toHaveProperty('discardAfterMin')
    expect(DEFAULT_SETTINGS.appearance.glass.overlayStyle).toBe('glass')
    expect(DEFAULT_SETTINGS.shortcuts).toEqual(DEFAULT_SHORTCUTS)
    expect(DEFAULT_SETTINGS.shortcuts['sidebar.toggle']).toBe('CmdOrCtrl+S')
  })

  it('loads garbage as defaults', () => {
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings('nope')).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings([1, 2])).toEqual(DEFAULT_SETTINGS)
  })

  it('fills missing fields with defaults but keeps valid user values', () => {
    const s = loadSettings({ version: 1, archive: { keepDays: 6 } })
    expect(s.archive.keepDays).toBe(6)
    expect(s.tabs.restoreOnLaunch).toBe(true)
  })

  it('loads settings saved before auto-archive and tab sleep were removed', () => {
    const s = loadSettings({
      version: SETTINGS_VERSION,
      tabs: { discardAfterMin: 30, closeBehavior: 'close' },
      archive: { enabled: true, afterHours: 12, exemptAudible: true, countClosedTime: true, keepDays: 7 },
    })
    expect(s.tabs.closeBehavior).toBe('close')
    expect(s.tabs).not.toHaveProperty('discardAfterMin')
    expect(s.archive).toEqual({ keepDays: 7 })
  })

  it('repairs an invalid section without discarding the valid ones', () => {
    const s = loadSettings({ version: 1, archive: { keepDays: 'soon' }, sidebar: { width: 300 } })
    expect(s.archive).toEqual(DEFAULT_SETTINGS.archive)
    expect(s.sidebar.width).toBe(300)
  })

  it('ignores settings from a newer version', () => {
    expect(loadSettings({ version: 999, sidebar: { width: 300 } })).toEqual(DEFAULT_SETTINGS)
  })

  it('merges partial patches and validates', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { appearance: { glass: { blur: 10 } } })
    expect(s.appearance.glass.blur).toBe(10)
    expect(s.appearance.glass.tintOpacity).toBe(DEFAULT_SETTINGS.appearance.glass.tintOpacity)
    expect(() => mergeSettings(DEFAULT_SETTINGS, { appearance: { glass: { blur: 500 } } })).toThrow()
  })
})

describe('v8 → v9', () => {
  it('adds network defaults and keeps existing values', () => {
    const s = loadSettings({ version: 8, appearance: { radius: 6 }, privacy: { doNotTrack: true } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.appearance.radius).toBe(6)
    expect(s.privacy.doNotTrack).toBe(true)
    expect(s.network).toEqual({ autoRetryOffline: true, offlinePollSeconds: 3 })
  })
})

describe('v9 → v10', () => {
  it('turns the old default-on edge hint off and keeps everything else', () => {
    const s = loadSettings({ version: 9, edges: { showHints: true, revealDelayMs: 0 } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.edges.showHints).toBe(false)
    expect(s.edges.revealDelayMs).toBe(0)
    expect(DEFAULT_SETTINGS.edges.showHints).toBe(false)
  })
})

describe('v10 → v11', () => {
  it('turns the single music preset into a one-item service list', () => {
    const s = loadSettings({ version: 10, panels: { musicPreset: 'youtube-music', musicCustomUrl: 'x.example' } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.panels.musicServices).toEqual(['youtube-music'])
    expect(s.panels.musicCustomUrl).toBe('x.example')
    expect((s.panels as Record<string, unknown>).musicPreset).toBeUndefined()
    expect(DEFAULT_SETTINGS.panels.musicServices).toEqual(['spotify'])
  })
  it('dedupes and caps the list', () => {
    expect(loadSettings({ version: 11, panels: { musicServices: ['spotify', 'spotify', 'soundcloud'] } }).panels.musicServices).toEqual(['spotify', 'soundcloud'])
  })
})

describe('v15 → v16', () => {
  it('drops the removed Google sign-in compatibility settings', () => {
    const s = loadSettings({ version: 15, advanced: { googleSignInCompat: true, googleSignInMode: 'firefox' }, privacy: { doNotTrack: true } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect((s as Record<string, unknown>).advanced).toBeUndefined()
    expect(s.privacy.doNotTrack).toBe(true)
  })
})

describe('v18 -> v19', () => {
  it("maps 'emoji' away (no emoji anywhere); v27 then lands every old style on line icons", () => {
    expect(loadSettings({ version: 18, sidebar: { spaceIconStyle: 'icon' } }).sidebar.spaceIconStyle).toBe('icon')
    expect(loadSettings({ version: 18, sidebar: { spaceIconStyle: 'emoji' } }).sidebar.spaceIconStyle).toBe('icon')
    expect(loadSettings({ version: 18 }).sidebar.spaceIconStyle).toBe('icon') // then v26 -> v27
  })
  it('v28 -> v29: passwords, auto picture in picture, ambient Spaces and rail peek take their defaults', () => {
    const s = loadSettings({ version: 28, tabs: { newTabPosition: 'bottom' } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.passwords).toEqual({ autofill: true, offerToSave: true })
    expect(s.tabs.autoPictureInPicture).toBe(true)
    expect(s.appearance.ambientSpaces).toBe(true)
    expect(s.sidebar.railPeek).toBe(true)
  })
  it('v27 -> v28: new tabs open at the bottom (old default top moves; the new default is bottom)', () => {
    expect(loadSettings({ version: 27, tabs: { newTabPosition: 'top' } }).tabs.newTabPosition).toBe('bottom')
    expect(loadSettings({ version: 28, tabs: { newTabPosition: 'top' } }).tabs.newTabPosition).toBe('top')
    expect(DEFAULT_SETTINGS.tabs.newTabPosition).toBe('bottom')
  })
  it('v26 -> v27: circles become SigmaOS-style line icons (the new default)', () => {
    expect(loadSettings({ version: 26, sidebar: { spaceIconStyle: 'circle' } }).sidebar.spaceIconStyle).toBe('icon')
    expect(loadSettings({ version: 27, sidebar: { spaceIconStyle: 'circle' } }).sidebar.spaceIconStyle).toBe('circle')
    expect(DEFAULT_SETTINGS.sidebar.spaceIconStyle).toBe('icon')
  })
  it("a v19 'icon' choice is kept; showUrlPill defaults on", () => {
    expect(loadSettings({ version: 19, sidebar: { spaceIconStyle: 'icon' } }).sidebar.spaceIconStyle).toBe('icon')
    expect(DEFAULT_SETTINGS.sidebar.showUrlPill).toBe(true)
  })
})

describe('v42 -> v43: Liquid Glass', () => {
  it("a saved window style moves to 'glass' (the owner asked for it); a fresh profile still starts on Classic", () => {
    expect(loadSettings({ version: 42, appearance: { style: 'nebula', colorStrength: 0.8 } }).appearance).toMatchObject({ style: 'glass', colorStrength: 0.8 })
    expect(loadSettings({ version: 42 }).appearance.style).toBe('glass')
    expect(loadSettings({ version: 30, appearance: { theme: 'dark' } }).appearance).toMatchObject({ style: 'glass', theme: 'dark' })
    expect(DEFAULT_SETTINGS.appearance.style).toBe('classic')
    // Chosen again after the move, it stays.
    expect(loadSettings({ version: SETTINGS_VERSION, appearance: { style: 'nebula' } }).appearance.style).toBe('nebula')
  })
  it('the Window Style command steps Classic, Nebula, Liquid Glass and round again', async () => {
    const { nextWindowStyle } = await import('../../src/shared/theme')
    expect([nextWindowStyle('classic'), nextWindowStyle('nebula'), nextWindowStyle('glass')]).toEqual(['nebula', 'glass', 'classic'])
  })
})
