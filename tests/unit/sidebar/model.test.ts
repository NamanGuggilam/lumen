import { describe, expect, it } from 'vitest'
import {
  buildSpaceView,
  isAwayFromHome,
  isHexColor,
  moveId,
  neighborSpaceId,
  pinnedColumns,
  prettyPath,
  spaceDirection,
  tabLabel,
} from '../../../src/renderer/src/chrome/sidebar/model'
import { MOCK_SNAPSHOT } from '../../../src/renderer/src/chrome/sidebar/mock'

describe('sidebar model', () => {
  it('isAwayFromHome compares origin+path, ignoring trailing slash/query', () => {
    const base = { pinned: true, pinnedUrl: 'https://a.com/x/' }
    expect(isAwayFromHome({ ...base, url: 'https://a.com/x?q=1' })).toBe(false)
    expect(isAwayFromHome({ ...base, url: 'https://a.com/y' })).toBe(true)
    expect(isAwayFromHome({ pinned: false, pinnedUrl: 'https://a.com', url: 'https://b.com' })).toBe(false)
  })
  it('pinnedColumns', () => {
    expect(pinnedColumns(248)).toBe(3)
    expect(pinnedColumns(340)).toBe(4)
  })
  it('spaceDirection / neighborSpaceId', () => {
    const sp = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(spaceDirection(sp, 'a', 'c')).toBe('next')
    expect(spaceDirection(sp, 'c', 'a')).toBe('prev')
    expect(neighborSpaceId(sp, 'a', -1)).toBeNull()
    expect(neighborSpaceId(sp, 'a', 1)).toBe('b')
  })
  it('moveId', () => {
    expect(moveId(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c'])
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
  })
  it('isHexColor and tabLabel', () => {
    expect(isHexColor('#7c6cff')).toBe(true)
    expect(isHexColor('7c6cff')).toBe(false)
    expect(tabLabel({ title: '', url: '' })).toBe('New Tab')
  })
  it('buildSpaceView splits pinned / loose / folders for the mock', () => {
    const v = buildSpaceView(MOCK_SNAPSHOT, 'space-1')
    expect(v.pinned).toHaveLength(4)
    expect(v.folders[0]?.tabs).toHaveLength(2)
    expect(v.loose.length).toBeGreaterThan(0)
    expect(v.loose.every((t) => !t.pinned && !t.folderId)).toBe(true)
  })
})

describe('unloaded tab labels', () => {
  it('derives a readable name from the URL path', () => {
    expect(prettyPath('https://en.wikipedia.org/wiki/Kerr_metric')).toBe('Kerr metric')
    expect(prettyPath('https://en.wikipedia.org/wiki/ER%3DEPR')).toBe('ER=EPR')
    expect(prettyPath('https://example.com/')).toBeNull()
    expect(prettyPath('https://x.com/status/18234234234')).toBeNull()
    expect(prettyPath('https://x.com/a/9f8e7d6c5b4a39281706f5e4d3c2b1a0')).toBeNull()
  })
  it('prefers a real title, then the pretty path, then the host', () => {
    expect(tabLabel({ title: 'Kerr metric - Wikipedia', url: 'https://en.wikipedia.org/wiki/Kerr_metric' })).toBe('Kerr metric - Wikipedia')
    expect(tabLabel({ title: 'https://en.wikipedia.org/wiki/Kerr_metric', url: 'https://en.wikipedia.org/wiki/Kerr_metric' })).toBe('Kerr metric')
    expect(tabLabel({ title: '', url: 'https://news.ycombinator.com/' })).toBe('news.ycombinator.com')
  })
})
