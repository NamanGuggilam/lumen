import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings } from '../../../src/shared/settings'
import { buildPatch, getAt, isDefault, splitPath } from '../../../src/renderer/src/settings/patch'

describe('patch building', () => {
  it('builds the minimal nested patch', () => {
    expect(buildPatch('appearance.glass.blur', 12)).toEqual({ appearance: { glass: { blur: 12 } } })
    expect(buildPatch('search.engine', 'kagi')).toEqual({ search: { engine: 'kagi' } })
  })
  it('keeps dotted command ids whole', () => {
    expect(splitPath('shortcuts.tab.new')).toEqual(['shortcuts', 'tab.new'])
    expect(buildPatch('shortcuts.tab.new', 'CmdOrCtrl+N')).toEqual({ shortcuts: { 'tab.new': 'CmdOrCtrl+N' } })
  })
  it('supports null and arrays', () => {
    expect(buildPatch('tabs.discardAfterMin', null)).toEqual({ tabs: { discardAfterMin: null } })
    expect(buildPatch('privacy.adblockExceptions', ['a.com'])).toEqual({ privacy: { adblockExceptions: ['a.com'] } })
  })
  it('applies through mergeSettings', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, buildPatch('shortcuts.tab.new', 'CmdOrCtrl+N'))
    expect(getAt(next, 'shortcuts.tab.new')).toBe('CmdOrCtrl+N')
    expect(next.appearance).toEqual(DEFAULT_SETTINGS.appearance)
  })
  it('detects defaults', () => {
    expect(isDefault(DEFAULT_SETTINGS, DEFAULT_SETTINGS, 'privacy.adblockExceptions')).toBe(true)
    const next = mergeSettings(DEFAULT_SETTINGS, buildPatch('privacy.adblockExceptions', ['a.com']))
    expect(isDefault(next, DEFAULT_SETTINGS, 'privacy.adblockExceptions')).toBe(false)
  })
})
