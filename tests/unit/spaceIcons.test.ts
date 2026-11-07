import { describe, expect, it } from 'vitest'
import { SPACE_ICON_NAMES, defaultSpaceIconName, normalizeSpaceIcon, parseSpaceIcon, resolveSpaceIcon, searchSpaceIcons } from '../../src/shared/spaceIcons'

describe('space icons', () => {
  it('parses lucide values, emoji and junk', () => {
    expect(parseSpaceIcon('lucide:mic')).toEqual({ kind: 'lucide', name: 'mic' })
    expect(parseSpaceIcon('lucide:nope')).toBeUndefined()
    expect(parseSpaceIcon('\u269b\ufe0f')).toBeUndefined() // legacy emoji are dropped
    expect(parseSpaceIcon('')).toBeUndefined()
    expect(parseSpaceIcon(undefined)).toBeUndefined()
  })
  it('normalizes: only lucide values survive', () => {
    expect(normalizeSpaceIcon('lucide:atom')).toBe('lucide:atom')
    expect(normalizeSpaceIcon('\u269b\ufe0f')).toBeUndefined()
    expect(normalizeSpaceIcon('lucide:nope')).toBeUndefined()
    expect(normalizeSpaceIcon(null)).toBeUndefined()
  })
  it('searches by name and keywords, all words must match', () => {
    expect(searchSpaceIcons('')).toHaveLength(SPACE_ICON_NAMES.length)
    expect(searchSpaceIcons('graduation')).toContain('graduation-cap')
    expect(searchSpaceIcons('student')).toContain('graduation-cap')
    expect(searchSpaceIcons('GYM fitness')).toEqual(['dumbbell'])
    expect(searchSpaceIcons('zzzz')).toEqual([])
  })
  it('has about 80+ distinct glyphs', () => {
    expect(new Set(SPACE_ICON_NAMES).size).toBe(SPACE_ICON_NAMES.length)
    expect(SPACE_ICON_NAMES.length).toBeGreaterThanOrEqual(80)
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
