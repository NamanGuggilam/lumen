import { describe, expect, it } from 'vitest'
import { SPACE_ICON_NAMES, defaultSpaceIconName, parseSpaceIcon, resolveSpaceIcon } from '../../src/shared/spaceIcons'

describe('space icons', () => {
  it('parses lucide values, emoji and junk', () => {
    expect(parseSpaceIcon('lucide:mic')).toEqual({ kind: 'lucide', name: 'mic' })
    expect(parseSpaceIcon('lucide:nope')).toBeUndefined()
    expect(parseSpaceIcon('\u269b\ufe0f')).toEqual({ kind: 'emoji', text: '\u269b\ufe0f' })
    expect(parseSpaceIcon('')).toBeUndefined()
    expect(parseSpaceIcon(undefined)).toBeUndefined()
  })
  it('has about 30 distinct glyphs', () => {
    expect(new Set(SPACE_ICON_NAMES).size).toBe(SPACE_ICON_NAMES.length)
    expect(SPACE_ICON_NAMES.length).toBeGreaterThanOrEqual(28)
  })
  it('guesses a default from the name, else a neutral dot', () => {
    expect(defaultSpaceIconName('School')).toBe('graduation-cap')
    expect(defaultSpaceIconName('Work')).toBe('briefcase')
    expect(defaultSpaceIconName('Research')).toBe('flask-conical')
    expect(defaultSpaceIconName('Zzz')).toBe('circle-dot')
    expect(resolveSpaceIcon({ name: 'Work' })).toEqual({ kind: 'lucide', name: 'briefcase' })
    expect(resolveSpaceIcon({ name: 'Work', icon: 'lucide:heart' })).toEqual({ kind: 'lucide', name: 'heart' })
  })
})
