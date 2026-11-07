import { describe, expect, it } from 'vitest'
import {
  buildSpaceView,
  canIndent,
  tabCountLabel,
  displayTitle,
  inboxSpace,
  normalSpaces,
  relativeTime,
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
  it('buildSpaceView builds the Locked grid and a one-level tree for the mock', () => {
    const v = buildSpaceView(MOCK_SNAPSHOT, 'space-1')
    expect(v.locked).toHaveLength(4)
    const papers = v.tree.find((n) => n.tab.customTitle === 'Papers')
    expect(papers?.children).toHaveLength(2)
    const collapsed = v.tree.find((n) => n.tab.collapsed)
    expect(collapsed?.children).toHaveLength(2)
    expect(v.tree.every((n) => !n.tab.pinned && !n.tab.parentId)).toBe(true)
  })
  it('stale or too-deep parents are shown at the top level', () => {
    const base = MOCK_SNAPSHOT.tabs.find((t) => t.spaceId === 'space-2' && !t.pinned)!
    const mk = (id: string, parentId: string | null, order: number) => ({ ...base, id, parentId, order, spaceId: 's' })
    const v = buildSpaceView({ tabs: [mk('a', null, 0), mk('b', 'a', 0), mk('c', 'b', 0), mk('d', 'gone', 1)] }, 's')
    expect(v.tree.map((n) => n.tab.id)).toEqual(['a', 'c', 'd'])
    expect(v.tree[0]!.children.map((c) => c.id)).toEqual(['b'])
  })
  it('displayTitle prefers the custom title', () => {
    expect(displayTitle({ title: 'T', url: 'https://a.com', customTitle: ' Mine ' })).toBe('Mine')
    expect(displayTitle({ title: 'T', url: 'https://a.com' })).toBe('T')
  })
  it('canIndent needs a previous top-level sibling and no subpages', () => {
    const v = buildSpaceView(MOCK_SNAPSHOT, 'space-1')
    expect(canIndent(v, v.tree[0]!.tab.id)).toBe(false)
    expect(canIndent(v, v.tree[1]!.tab.id)).toBe(false) // has subpages
    expect(canIndent(v, v.tree[2]!.tab.id)).toBe(false) // previous item is the Mail folder
    expect(canIndent(v, v.tree[3]!.tab.id)).toBe(true)
  })
  it('folders interleave with loose tabs by order; counts include every tab inside', () => {
    const v = buildSpaceView(MOCK_SNAPSHOT, 'space-1')
    expect(v.items.map((i) => (i.kind === 'folder' ? 'F:' + i.node.folder.name : i.node.tab.title)).slice(0, 4)).toEqual(['Papers reading list', 'Kerr geodesics', 'F:Mail', 'Loading a very long page title that should truncate nicely'])
    const mail = v.items.find((i) => i.kind === 'folder' && i.node.folder.id === 'folder-mail')!
    expect(mail.kind === 'folder' && mail.node.tabCount).toBe(3)
    expect(v.tree.some((n) => n.tab.folderId)).toBe(false)
  })
  it('a tab in a missing folder is shown loose; tabCountLabel pluralises', () => {
    const base = MOCK_SNAPSHOT.tabs.find((t) => t.spaceId === 'space-2' && !t.pinned)!
    const v = buildSpaceView({ tabs: [{ ...base, id: 'x', spaceId: 's', folderId: 'gone', parentId: null }] }, 's')
    expect(v.tree.map((n) => n.tab.id)).toEqual(['x'])
    expect(tabCountLabel(1)).toBe('1 page')
    expect(tabCountLabel(3)).toBe('3 pages')
  })
  it('relativeTime / inbox helpers', () => {
    expect(relativeTime(0, 30_000)).toBe('just now')
    expect(relativeTime(0, 5 * 60_000)).toBe('5m ago')
    expect(relativeTime(0, 3 * 3_600_000)).toBe('3h ago')
    expect(relativeTime(0, 2 * 86_400_000)).toBe('2d ago')
    expect(inboxSpace(MOCK_SNAPSHOT.spaces)?.kind).toBe('inbox')
    expect(normalSpaces(MOCK_SNAPSHOT.spaces).every((s) => s.kind !== 'inbox')).toBe(true)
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

import { snoozeChoices, wakeLabel, whenLabel, fromLocalInput, toLocalInput } from '../../../src/renderer/src/chrome/sidebar/snooze'

describe('snooze (sidebar)', () => {
  // Wednesday 2026-11-04 10:30 local
  const now = new Date(2026, 10, 4, 10, 30)
  it('menu entries pair preset labels with resolved times', () => {
    const c = snoozeChoices(now)
    expect(c.map((x) => x.label)).toEqual(['Later today', 'This evening', 'Tomorrow', 'This weekend', 'Next week'])
    expect(c.find((x) => x.preset === 'tomorrow')!.when).toBe('Tomorrow · 9:00 AM')
    expect(c.find((x) => x.preset === 'laterToday')!.when).toBe('Today · 1:30 PM')
    expect(c.find((x) => x.preset === 'thisEvening')!.when).toBe('Today · 6:00 PM')
    expect(c.find((x) => x.preset === 'thisWeekend')!.when).toBe('Saturday · 9:00 AM')
    expect(c.find((x) => x.preset === 'nextWeek')!.when).toBe('Monday · 9:00 AM')
  })
  it('evening is hidden after 5pm', () => {
    expect(snoozeChoices(new Date(2026, 10, 4, 17, 30)).map((x) => x.preset)).not.toContain('thisEvening')
  })
  it('wake label', () => {
    const t = new Date(2026, 10, 5, 9, 0).getTime()
    expect(wakeLabel(t, now.getTime())).toBe('Back tomorrow at 9:00 AM')
    expect(wakeLabel(new Date(2026, 10, 4, 15, 5).getTime(), now.getTime())).toBe('Back today at 3:05 PM')
    expect(wakeLabel(new Date(2026, 10, 20, 0, 0).getTime(), now.getTime())).toBe('Back Nov 20 at 12:00 AM')
    expect(whenLabel(t, now.getTime())).toBe('Tomorrow · 9:00 AM')
  })
  it('datetime-local round trip', () => {
    const t = new Date(2026, 10, 5, 9, 7).getTime()
    expect(toLocalInput(t)).toBe('2026-11-05T09:07')
    expect(fromLocalInput('2026-11-05T09:07')).toBe(t)
    expect(fromLocalInput('')).toBeNull()
  })
  it('buildSpaceView ignores snoozed tabs', () => {
    const tabs = MOCK_SNAPSHOT.tabs.filter((t) => t.spaceId === 'space-1')
    const victim = tabs.find((t) => !t.pinned && !t.parentId)!
    const snap = { tabs: MOCK_SNAPSHOT.tabs.map((t) => (t.id === victim.id ? { ...t, snoozedUntil: 1 } : t)) }
    const view = buildSpaceView(snap, 'space-1')
    expect(view.tree.some((n) => n.tab.id === victim.id)).toBe(false)
    expect(buildSpaceView(MOCK_SNAPSHOT, 'space-1').tree.some((n) => n.tab.id === victim.id)).toBe(true)
  })
})
