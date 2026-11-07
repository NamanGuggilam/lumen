import { describe, expect, it, vi } from 'vitest'
import { appIconDir, applyAppIcon } from '../../src/main/appIcon'
import { DEFAULT_SETTINGS, loadSettings, SETTINGS_VERSION } from '../../src/shared/settings'

describe('app icon', () => {
  it('defaults to Serif L (C) and migrates v11 -> v12', () => {
    expect(DEFAULT_SETTINGS.appearance.appIcon).toBe('serif')
    const s = loadSettings({ version: 11, appearance: { radius: 6 } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.appearance.appIcon).toBe('serif')
    expect(s.appearance.radius).toBe(6)
  })
  it('resolves the packaged and dev icon folders', () => {
    expect(appIconDir(true, '/A/Lumen.app/Contents/Resources', '/x')).toBe('/A/Lumen.app/Contents/Resources/app-icons')
    expect(appIconDir(false, '/r', '/repo')).toBe('/repo/resources/app-icons')
  })
  it('sets the Dock icon on macOS only, once per change, and skips missing files', () => {
    const dock = { setIcon: vi.fn() }
    const base = { platform: 'darwin', dock, dir: '/icons', exists: () => true }
    expect(applyAppIcon('glow', base)).toBe('/icons/glow.png')
    expect(applyAppIcon('glow', base)).toBe('/icons/glow.png') // unchanged: no second call
    expect(dock.setIcon).toHaveBeenCalledTimes(1)
    applyAppIcon('card', base)
    expect(dock.setIcon).toHaveBeenLastCalledWith('/icons/card.png')
    expect(applyAppIcon('serif', { ...base, platform: 'win32' })).toBeNull()
    expect(applyAppIcon('serif', { ...base, dock: undefined })).toBeNull()
    expect(applyAppIcon('serif', { ...base, exists: () => false })).toBeNull()
  })
})
