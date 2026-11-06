import { describe, expect, it } from 'vitest'
import { ALL_ENTRIES } from '../../../src/renderer/src/settings/registry'
import { searchEntries } from '../../../src/renderer/src/settings/search'

const ids = (q: string) => searchEntries(ALL_ENTRIES, q).flatMap((g) => g.entries.map((e) => e.id))

describe('search', () => {
  it('empty query returns everything, grouped in category order', () => {
    const g = searchEntries(ALL_ENTRIES, '')
    expect(g[0]!.category).toBe('general')
    expect(g.flatMap((x) => x.entries).length).toBe(ALL_ENTRIES.length)
  })
  it('matches labels', () => expect(ids('glass blur')).toContain('appearance.glass.blur'))
  it('matches keywords', () => expect(ids('dark mode')).toContain('appearance.theme'))
  it('matches descriptions', () => expect(ids('subdomains')).toContain('privacy.adblockExceptions'))
  it('matches category names', () => {
    expect(searchEntries(ALL_ENTRIES, 'privacy').map((x) => x.category)).toContain('privacy')
  })
  it('is case insensitive and needs every token', () => {
    expect(ids('ANIMATION speed')).toContain('appearance.motionScale')
    expect(ids('animation zzzzqq')).toEqual([])
  })
  it('finds shortcuts and extra blocks', () => {
    expect(ids('reopen')).toContain('shortcuts.tab.reopen')
    expect(ids('cookies')).toContain('section.clearData')
  })
  it('returns nothing for gibberish', () => expect(searchEntries(ALL_ENTRIES, 'qqqzzz')).toEqual([]))
})
