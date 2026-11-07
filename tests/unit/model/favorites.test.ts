import { describe, expect, it } from 'vitest'
import BetterSqlite3 from 'better-sqlite3'
import { archiveTabs, selectTabsToArchive } from '../../../src/main/model'
import { FavoritesStore, type FavoritesRepo } from '../../../src/main/model/favorites'
import { openDatabase } from '../../../src/main/db'
import { MIGRATIONS, runMigrations } from '../../../src/main/db/migrations'
import { selectTabsToSuspend } from '../../../src/main/views/suspend'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'
import { favoriteAway, homeDomain, isFavoritableUrl, sameFavoritePage, urlPillInfo, type Favorite } from '../../../src/shared/favorites'
import { assertDense, H, makeModel } from './helpers'

function memRepo(initial: Favorite[] = []): FavoritesRepo & { rows: Map<string, Favorite> } {
  const rows = new Map(initial.map((f) => [f.id, { ...f }]))
  return { rows, all: () => [...rows.values()].map((f) => ({ ...f })), upsert: (f) => void rows.set(f.id, { ...f }), delete: (id) => void rows.delete(id) }
}
const store = (repo = memRepo()) => {
  let n = 0
  return { s: new FavoritesStore(repo, () => `f${++n}`), repo }
}

describe('shared/favorites helpers', () => {
  it('only http(s) pages are favoritable', () => {
    expect(isFavoritableUrl('https://a.com')).toBe(true)
    expect(isFavoritableUrl('http://a.com')).toBe(true)
    expect(isFavoritableUrl('lumen://settings')).toBe(false)
    expect(isFavoritableUrl('nope')).toBe(false)
  })
  it('away from home ignores trailing slash, query and hash but not the path', () => {
    expect(sameFavoritePage('https://a.com/', 'https://a.com')).toBe(true)
    expect(favoriteAway('https://a.com/app', 'https://a.com/app/?x=1#y')).toBe(false)
    expect(favoriteAway('https://a.com/app', 'https://a.com/other')).toBe(true)
    expect(favoriteAway('https://a.com', 'https://b.com')).toBe(true)
  })
  it('domain and URL pill info', () => {
    expect(homeDomain('https://www.github.com/x')).toBe('github.com')
    expect(urlPillInfo('https://www.howtogeek.com/a')).toEqual({ domain: 'howtogeek.com', secure: true })
    expect(urlPillInfo('http://example.com')).toEqual({ domain: 'example.com', secure: false })
    expect(urlPillInfo('about:blank')).toBeNull()
  })
})

describe('FavoritesStore', () => {
  it('adds in order, dedupes by page, persists', () => {
    const { s, repo } = store()
    const a = s.add('p', { url: 'https://a.com', title: 'A' })
    const b = s.add('p', { url: 'https://b.com' })
    expect(s.add('p', { url: 'https://a.com/' }).id).toBe(a.id)
    expect(s.list('p').map((f) => [f.id, f.order])).toEqual([[a.id, 0], [b.id, 1]])
    expect(repo.rows.size).toBe(2)
    expect(s.get(b.id)!.title).toBe('https://b.com')
  })
  it('are per profile: another profile has none', () => {
    const { s } = store()
    s.add('personal', { url: 'https://a.com' })
    expect(s.list('school')).toEqual([])
    s.add('school', { url: 'https://a.com' }) // the same page may be a favorite in each profile
    expect(s.list('school')).toHaveLength(1)
  })
  it('inserts at an index and reorders with dense orders', () => {
    const { s } = store()
    const [a, b, c] = ['a', 'b', 'c'].map((x) => s.add('p', { url: `https://${x}.com` }))
    const d = s.add('p', { url: 'https://d.com' }, 1)
    expect(s.list('p').map((f) => f.id)).toEqual([a!.id, d.id, b!.id, c!.id])
    s.move(c!.id, 0)
    expect(s.list('p').map((f) => f.id)).toEqual([c!.id, a!.id, d.id, b!.id])
    s.move(c!.id, 99)
    expect(s.list('p').map((f) => f.order)).toEqual([0, 1, 2, 3])
    expect(s.list('p').at(-1)!.id).toBe(c!.id)
  })
  it('remove closes the gap; unknown ids are ignored', () => {
    const { s, repo } = store()
    const a = s.add('p', { url: 'https://a.com' })
    const b = s.add('p', { url: 'https://b.com' })
    expect(s.remove(a.id)?.id).toBe(a.id)
    expect(s.remove('zzz')).toBeUndefined()
    expect(s.list('p').map((f) => [f.id, f.order])).toEqual([[b.id, 0]])
    expect(repo.rows.has(a.id)).toBe(false)
  })
  it('rejects non-web pages', () => {
    expect(() => store().s.add('p', { url: 'lumen://settings' })).toThrow()
  })
  it('updateMeta only writes on change', () => {
    const { s, repo } = store()
    const a = s.add('p', { url: 'https://a.com', title: 'A' })
    let writes = 0
    const up = repo.upsert
    repo.upsert = (f) => {
      writes++
      up(f)
    }
    s.updateMeta(a.id, { title: 'A' })
    expect(writes).toBe(0)
    s.updateMeta(a.id, { title: 'A2', faviconUrl: 'https://a.com/i.png' })
    expect(writes).toBe(1)
    expect(s.get(a.id)).toMatchObject({ title: 'A2', faviconUrl: 'https://a.com/i.png' })
  })
  it('loads what the repo holds', () => {
    const repo = memRepo([{ id: 'x', profileId: 'p', url: 'https://x.com', title: 'X', order: 0 }])
    expect(store(repo).s.list('p')).toHaveLength(1)
  })
})

describe('BrowserModel: favorite tabs', () => {
  it('adopting a tab takes it out of the Tabs list, orders stay dense, subpages are promoted', () => {
    const { model } = makeModel()
    const space = model.spaces[0]!.id
    const a = model.createTab({ url: 'https://a.com', spaceId: space })
    const b = model.createTab({ url: 'https://b.com', spaceId: space })
    const kid = model.createTab({ url: 'https://k.com', parentId: b.id })
    model.adoptAsFavorite(b.id, 'fav1')
    expect(model.getTab(b.id)!.favoriteId).toBe('fav1')
    expect(model.getTab(kid.id)!.parentId).toBeNull()
    expect(model.visualOrder(space)).not.toContain(b.id)
    expect(model.visualOrder(space)).toContain(a.id)
    expect(model.favoriteTab('fav1')!.id).toBe(b.id)
    assertDense(model)
  })
  it('a locked tab can become a favorite (it unlocks)', () => {
    const { model } = makeModel()
    const t = model.createTab({ url: 'https://a.com' })
    model.lockTab(t.id)
    model.adoptAsFavorite(t.id, 'fav1')
    expect(model.getTab(t.id)).toMatchObject({ pinned: false, favoriteId: 'fav1' })
    assertDense(model)
  })
  it('favorite tabs refuse lock / move / snooze', () => {
    const { model } = makeModel()
    const t = model.createTab({ url: 'https://a.com' })
    model.adoptAsFavorite(t.id, 'f')
    expect(() => model.lockTab(t.id)).toThrow()
    expect(() => model.moveTab(t.id, { index: 0 })).toThrow()
    expect(() => model.snoozeTab(t.id, Date.now() + 1000)).toThrow()
  })
  it('closing a favorite tab only puts it to sleep: no reopen entry', () => {
    const { model } = makeModel()
    const t = model.createTab({ url: 'https://a.com' })
    model.adoptAsFavorite(t.id, 'f')
    model.closeTab(t.id)
    expect(model.getTab(t.id)).toBeUndefined()
    expect(model.closedTabCount).toBe(0)
  })
  it('releasing puts the tab back at the top of its Space', () => {
    const { model } = makeModel()
    const space = model.spaces[0]!.id
    model.createTab({ url: 'https://a.com', spaceId: space })
    const t = model.createTab({ url: 'https://b.com', spaceId: space })
    model.adoptAsFavorite(t.id, 'f')
    model.releaseFavoriteTab(t.id)
    expect(model.getTab(t.id)!.favoriteId).toBeUndefined()
    expect(model.visualOrder(space)[0]).toBe(t.id)
    assertDense(model)
  })
  it('a favorite tab follows you to another Space and the old Space picks another active tab', () => {
    const { model } = makeModel()
    const [s1, s2] = model.spaces
    const keep = model.createTab({ url: 'https://k.com', spaceId: s1!.id })
    const fav = model.createTab({ url: 'https://f.com', spaceId: s1!.id })
    model.adoptAsFavorite(fav.id, 'f')
    model.activateTab(fav.id)
    model.moveFavoriteTabToSpace(fav.id, s2!.id)
    expect(model.getTab(fav.id)!.spaceId).toBe(s2!.id)
    expect(model.activeTabBySpace[s1!.id]).toBe(keep.id)
  })
  it('createFavoriteTab opens outside every ordering; a link from it opens as a normal tab', () => {
    const { model } = makeModel()
    const space = model.spaces[0]!.id
    const t = model.createFavoriteTab({ spaceId: space, url: 'https://f.com', favoriteId: 'f' })
    expect(model.visualOrder(space)).not.toContain(t.id)
    const link = model.createTab({ url: 'https://l.com', parentId: t.id })
    expect(link.parentId).toBeNull()
    expect(link.spaceId).toBe(space)
    expect(() => model.createFavoriteTab({ spaceId: space, url: 'https://f.com', favoriteId: 'f' })).toThrow()
  })
})

describe('Favorites never archive or suspend', () => {
  it('the archive selector skips favorite tabs even when long unfocused', () => {
    const { model, clock } = makeModel()
    const space = model.spaces[0]!.id
    const a = model.createTab({ url: 'https://a.com', spaceId: space })
    const b = model.createTab({ url: 'https://b.com', spaceId: space })
    model.adoptAsFavorite(b.id, 'f')
    clock.t += 100 * H
    const ids = selectTabsToArchive({ tabs: model.tabs, activeTabIds: [], audibleTabIds: [], now: clock.t, archive: DEFAULT_SETTINGS.archive })
    expect(ids).toContain(a.id)
    expect(ids).not.toContain(b.id)
    expect(archiveTabs(model, [a.id], 'auto')).toHaveLength(1)
  })
  it('suspension skips audible favorite tabs, wherever they live', () => {
    const out = selectTabsToSuspend({
      liveIds: ['fav-audible', 'fav-quiet'],
      shownIds: [],
      lastShownAt: new Map(),
      now: 10_000_000,
      afterMin: 1,
      exempt: { locked: new Set(), audible: new Set(['fav-audible']), panelIds: new Set() },
    })
    expect(out).toEqual(['fav-quiet'])
  })
})

describe('DB: migration 10 and persistence', () => {
  it('creates favorites, adds tabs.favorite_id and clears emoji Space icons', () => {
    const db = new BetterSqlite3(':memory:')
    runMigrations(db, MIGRATIONS.filter((m) => m.version <= 9))
    db.exec("INSERT INTO spaces (id, name, color, icon, sort_order, created_at, partition) VALUES ('a','A','#000000','⚛️',0,0,'persist:a'), ('b','B','#000000','lucide:atom',1,0,'persist:b')")
    runMigrations(db)
    expect(db.prepare('SELECT id, icon FROM spaces ORDER BY id').all()).toEqual([
      { id: 'a', icon: null },
      { id: 'b', icon: 'lucide:atom' },
    ])
    expect(db.prepare("SELECT name FROM pragma_table_info('tabs') WHERE name = 'favorite_id'").all()).toHaveLength(1)
    expect(db.prepare('SELECT count(*) AS n FROM favorites').get()).toEqual({ n: 0 })
  })
  it('favorites and the tab link survive a reload', () => {
    const db = openDatabase(':memory:')
    const s = new FavoritesStore(db.favorites, () => 'fav-1')
    s.add('personal', { url: 'https://a.com', title: 'A', faviconUrl: 'https://a.com/i.png' })
    expect(new FavoritesStore(db.favorites, () => 'x').list('personal')).toEqual([
      { id: 'fav-1', profileId: 'personal', url: 'https://a.com', title: 'A', faviconUrl: 'https://a.com/i.png', order: 0 },
    ])
    db.spaces.upsert({ id: 's', name: 'S', color: '#000000', order: 0, createdAt: 0, partition: 'persist:s' })
    db.tabs.upsert({ id: 't', spaceId: 's', folderId: null, parentId: null, favoriteId: 'fav-1', url: 'https://a.com', title: 'A', pinned: false, order: 0, createdAt: 0, lastFocusedAt: 0 })
    expect(db.tabs.all()[0]!.favoriteId).toBe('fav-1')
  })
})
