import { describe, expect, it } from 'vitest'
import { folderSuggestions, folderSuggestionText, nextFolderSuggestion, siteOf, suggestionKey } from '../../src/shared/smartFolders'

let n = 0
const tab = (url: string, extra: Record<string, unknown> = {}) => ({ id: `t${++n}`, spaceId: 's', url, pinned: false, folderId: null, parentId: null, ...extra })
const none = new Set<string>()

describe('siteOf', () => {
  it('is the host without www, for web pages only', () => {
    expect(siteOf('https://www.github.com/a/b?x=1')).toBe('github.com')
    expect(siteOf('http://localhost:3000/x')).toBe('localhost:3000')
    expect(siteOf('lumen://settings')).toBeNull()
    expect(siteOf('not a url')).toBeNull()
  })
})

describe('folderSuggestions', () => {
  it('offers a site with three or more loose tabs, most tabs first', () => {
    const tabs = [tab('https://github.com/a'), tab('https://arxiv.org/1'), tab('https://github.com/b'), tab('https://arxiv.org/2'), tab('https://www.github.com/c'), tab('https://arxiv.org/3'), tab('https://github.com/d'), tab('https://x.com/')]
    const list = folderSuggestions(tabs, [], 's', none)
    expect(list.map((s) => [s.site, s.tabIds.length])).toEqual([
      ['github.com', 4],
      ['arxiv.org', 3],
    ])
    expect(folderSuggestionText(list[0]!)).toBe('Group 4 github.com tabs into a folder?')
  })
  it('ignores tabs in folders, subpages, locked, favorite and snoozed tabs, and other Spaces', () => {
    const tabs = [
      tab('https://a.com/1'),
      tab('https://a.com/2'),
      tab('https://a.com/3', { folderId: 'f' }),
      tab('https://a.com/4', { parentId: 'p' }),
      tab('https://a.com/5', { pinned: true }),
      tab('https://a.com/6', { favoriteId: 'fav' }),
      tab('https://a.com/7', { snoozedUntil: 5 }),
      tab('https://a.com/8', { spaceId: 'other' }),
    ]
    expect(folderSuggestions(tabs, [], 's', none)).toEqual([])
  })
  it('skips a site a smart folder already covers, and a declined site', () => {
    const tabs = [tab('https://a.com/1'), tab('https://a.com/2'), tab('https://a.com/3')]
    expect(folderSuggestions(tabs, [{ id: 'f', spaceId: 's', order: 0, rules: ['a.com'] }], 's', none)).toEqual([])
    expect(folderSuggestions(tabs, [{ id: 'f', spaceId: 'other', order: 0, rules: ['a.com'] }], 's', none)).toHaveLength(1)
    expect(folderSuggestions(tabs, [], 's', new Set([suggestionKey('s', 'a.com')]))).toEqual([])
  })
})

describe('nextFolderSuggestion', () => {
  const three = [tab('https://a.com/1'), tab('https://a.com/2'), tab('https://a.com/3')]
  it('tabs already open at launch are not offered; one more tab is', () => {
    const seen = new Map<string, number>()
    expect(nextFolderSuggestion('s', folderSuggestions(three, [], 's', none), seen, true)).toBeNull()
    expect(nextFolderSuggestion('s', folderSuggestions(three, [], 's', none), seen)).toBeNull()
    const four = [...three, tab('https://a.com/4')]
    expect(nextFolderSuggestion('s', folderSuggestions(four, [], 's', none), seen)?.tabIds).toHaveLength(4)
    expect(nextFolderSuggestion('s', folderSuggestions(four, [], 's', none), seen)).toBeNull() // offered once
  })
  it('reaching three is offered; dropping below and coming back is offered again', () => {
    const seen = new Map<string, number>()
    expect(nextFolderSuggestion('s', folderSuggestions(three.slice(0, 2), [], 's', none), seen)).toBeNull()
    expect(nextFolderSuggestion('s', folderSuggestions(three, [], 's', none), seen)?.site).toBe('a.com')
    expect(nextFolderSuggestion('s', folderSuggestions(three.slice(0, 2), [], 's', none), seen)).toBeNull()
    expect(nextFolderSuggestion('s', folderSuggestions(three, [], 's', none), seen)?.site).toBe('a.com')
  })
  it('another Space keeps its own counts', () => {
    const seen = new Map<string, number>([[suggestionKey('other', 'a.com'), 3]])
    nextFolderSuggestion('s', [], seen)
    expect(seen.get(suggestionKey('other', 'a.com'))).toBe(3)
  })
})
