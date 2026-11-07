import BetterSqlite3 from 'better-sqlite3'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import {
  CHROME_EPOCH_OFFSET_MS,
  chromeTimeToMs,
  browserUserDataDir,
  countTrashBookmarks,
  VIVALDI_TRASH_FOLDER,
  chromeUserDataDir,
  detectProfiles,
  mapChromeHistory,
  parseChromeBookmarks,
  readChromeHistory,
} from '../../../src/main/importers/chrome'
import { importSources, runImport } from '../../../src/main/importers'
import { onboardingSteps } from '../../../src/shared/onboarding'

const toChrome = (ms: number) => (ms + CHROME_EPOCH_OFFSET_MS) * 1000
const DAY = 86_400_000

let dir: string
let db: Db
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lumen-chrome-test-'))
  db = openDatabase(':memory:')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const bookmarksJson = {
  roots: {
    bookmark_bar: {
      id: '1',
      type: 'folder',
      name: 'Bookmarks bar',
      children: [
        { id: '5', type: 'url', name: 'Kerr metric', url: 'https://en.wikipedia.org/wiki/Kerr_metric', date_added: String(toChrome(1_700_000_000_000)) },
        {
          id: '6',
          type: 'folder',
          name: 'Physics',
          children: [
            { id: '7', type: 'url', name: 'arXiv', url: 'https://arxiv.org/' },
            { id: '8', type: 'url', name: 'bookmarklet', url: 'javascript:alert(1)' },
          ],
        },
        { id: '9', type: 'folder', name: 'Empty', children: [] },
        { id: '10', type: 'folder', name: 'Only junk', children: [{ id: '11', type: 'url', name: 'Settings', url: 'chrome://settings' }] },
      ],
    },
    other: { id: '2', type: 'folder', name: 'Other bookmarks', children: [{ id: '12', type: 'url', name: 'Later', url: 'http://example.com/later' }] },
    synced: { id: '3', type: 'folder', name: 'Mobile bookmarks', children: [] },
  },
}

describe('chromeTimeToMs', () => {
  it('converts WebKit microseconds to epoch ms', () => {
    expect(chromeTimeToMs(toChrome(1_700_000_000_000))).toBe(1_700_000_000_000)
  })
  it('maps zero / junk to 0', () => {
    expect(chromeTimeToMs(0)).toBe(0)
    expect(chromeTimeToMs(NaN)).toBe(0)
  })
})

describe('chromeUserDataDir', () => {
  it('LUMEN_CHROME_DIR wins', () => {
    expect(chromeUserDataDir({ LUMEN_CHROME_DIR: '/x/fixture' }, 'darwin', '/Users/a')).toBe('/x/fixture')
  })
  it('defaults per platform', () => {
    expect(chromeUserDataDir({}, 'darwin', '/Users/a')).toBe('/Users/a/Library/Application Support/Google/Chrome')
    expect(chromeUserDataDir({}, 'linux', '/home/a')).toBe('/home/a/.config/google-chrome')
  })
})

describe('parseChromeBookmarks', () => {
  const rows = parseChromeBookmarks(bookmarksJson, 'Default')
  it('keeps the folder tree with stable ids', () => {
    const bar = rows.find((r) => r.title === 'Bookmarks bar')!
    expect(bar).toMatchObject({ kind: 'folder', parentId: null, order: 0, id: 'chrome:Default:1' })
    const physics = rows.find((r) => r.title === 'Physics')!
    expect(physics.parentId).toBe(bar.id)
    expect(rows.find((r) => r.title === 'arXiv')!.parentId).toBe(physics.id)
    expect(rows.find((r) => r.title === 'Kerr metric')).toMatchObject({ parentId: bar.id, order: 0, addedAt: 1_700_000_000_000 })
    expect(rows.find((r) => r.title === 'Other bookmarks')).toMatchObject({ parentId: null, order: 1 })
  })
  it('drops non-web links and folders with no links', () => {
    const titles = rows.map((r) => r.title)
    expect(titles).not.toContain('bookmarklet')
    expect(titles).not.toContain('Settings')
    expect(titles).not.toContain('Empty')
    expect(titles).not.toContain('Only junk')
    expect(titles).not.toContain('Mobile bookmarks')
    expect(rows.filter((r) => r.kind === 'url')).toHaveLength(3)
  })
  it('is safe on garbage', () => {
    expect(parseChromeBookmarks(null)).toEqual([])
    expect(parseChromeBookmarks({ roots: 5 })).toEqual([])
    expect(parseChromeBookmarks({ roots: { bookmark_bar: { children: [null, 7, { type: 'url' }] } } })).toEqual([])
  })
})

describe('detectProfiles', () => {
  it('finds Default and Profile N with names from Local State, ignores the rest', () => {
    mkdirSync(join(dir, 'Default'))
    writeFileSync(join(dir, 'Default', 'Bookmarks'), '{}')
    mkdirSync(join(dir, 'Profile 2'))
    writeFileSync(join(dir, 'Profile 2', 'History'), '')
    mkdirSync(join(dir, 'Profile 10'))
    writeFileSync(join(dir, 'Profile 10', 'History'), '')
    mkdirSync(join(dir, 'Profile 3')) // empty: no data
    mkdirSync(join(dir, 'Crashpad'))
    writeFileSync(join(dir, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Naman' }, 'Profile 2': { name: 'School' } } } }))
    expect(detectProfiles(dir)).toEqual([
      { id: 'Default', name: 'Naman', hasBookmarks: true, hasHistory: false },
      { id: 'Profile 2', name: 'School', hasBookmarks: false, hasHistory: true },
      { id: 'Profile 10', name: 'Profile 10', hasBookmarks: false, hasHistory: true },
    ])
  })
  it('returns [] when Chrome is not installed', () => {
    expect(detectProfiles(join(dir, 'nope'))).toEqual([])
    expect(importSources((id) => (id === 'chrome' ? join(dir, 'nope') : null))).toEqual([])
  })
})

describe('mapChromeHistory', () => {
  it('maps counts, times and typed visits; keeps http(s) only', () => {
    const out = mapChromeHistory(
      [
        { url: 'https://a.com/', title: ' A ', visit_count: 7, typed_count: 2, last_visit_time: toChrome(5000) },
        { url: 'chrome://version', title: 'v', visit_count: 1, typed_count: 0, last_visit_time: toChrome(1) },
        { url: 'https://b.com/', title: null, visit_count: 0, typed_count: 0, last_visit_time: toChrome(9000) },
      ],
      [
        { url: 'https://a.com/', visit_time: toChrome(5000), transition: 0x01 | 0x20000000 },
        { url: 'https://a.com/', visit_time: toChrome(4000), transition: 0 },
      ],
    )
    expect(out.map((o) => o.url)).toEqual(['https://a.com/', 'https://b.com/'])
    expect(out[0]).toMatchObject({ title: 'A', visitCount: 7, typedCount: 2, lastVisitAt: 5000 })
    expect(out[0]!.visits).toEqual([{ at: 5000, typed: true }, { at: 4000, typed: false }])
    // no sampled visits: one synthetic visit so frecency still works; visit_count floors at 1
    expect(out[1]).toMatchObject({ title: '', visitCount: 1, visits: [{ at: 9000, typed: false }] })
  })
})

/** A small History DB with Chrome's schema. */
function makeHistory(profileDir: string, now: number): void {
  mkdirSync(profileDir, { recursive: true })
  const h = new BetterSqlite3(join(profileDir, 'History'))
  h.exec(`
    CREATE TABLE urls (id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);
    CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER, transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL);
  `)
  const u = h.prepare('INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time, hidden) VALUES (?, ?, ?, ?, ?, ?)')
  const v = h.prepare('INSERT INTO visits (url, visit_time, transition) VALUES (?, ?, ?)')
  u.run('https://arxiv.org/', 'arXiv', 40, 12, toChrome(now - DAY), 0)
  u.run('https://old.example.com/', 'Old', 2, 0, toChrome(now - 400 * DAY), 0)
  u.run('https://hidden.example.com/', 'Hidden', 3, 0, toChrome(now), 1)
  u.run('file:///etc/hosts', 'file', 5, 0, toChrome(now), 0)
  u.run('https://never.example.com/', 'Never', 0, 0, toChrome(now), 0)
  for (let i = 0; i < 15; i++) v.run(1, toChrome(now - DAY - i * 3600_000), i % 3 === 0 ? 1 : 0)
  v.run(2, toChrome(now - 400 * DAY), 0)
  h.close()
}

describe('readChromeHistory + import', () => {
  const now = 1_800_000_000_000
  it('reads a copy read-only and leaves the original untouched', () => {
    const p = join(dir, 'Default')
    makeHistory(p, now)
    const rows = readChromeHistory(p)
    expect(rows.map((r) => r.url).sort()).toEqual(['https://arxiv.org/', 'https://old.example.com/'])
    const arxiv = rows.find((r) => r.url === 'https://arxiv.org/')!
    expect(arxiv).toMatchObject({ title: 'arXiv', visitCount: 40, typedCount: 12, lastVisitAt: now - DAY })
    expect(arxiv.visits).toHaveLength(10) // sampled to the 10 most recent
    expect(arxiv.visits[0]!.at).toBe(now - DAY)
    // the original is still a readable, unmodified database
    const orig = new BetterSqlite3(join(p, 'History'), { readonly: true })
    expect((orig.prepare('SELECT COUNT(*) AS n FROM urls').get() as { n: number }).n).toBe(5)
    orig.close()
  })
  it('imports into Lumen history with counts, last visit and frecency; re-import does not double', () => {
    const p = join(dir, 'Default')
    makeHistory(p, now)
    mkdirSync(join(dir, 'Default'), { recursive: true })
    writeFileSync(join(p, 'Bookmarks'), JSON.stringify(bookmarksJson))
    const r1 = runImport(db, { browser: 'chrome', profileId: 'Default', bookmarks: true, history: true, dir, now })
    expect(r1).toEqual({ ok: true, bookmarks: 3, folders: 3, history: 2 })
    const top = db.history.topByFrecency(10)
    expect(top.map((t) => t.url)).toEqual(['https://arxiv.org/', 'https://old.example.com/'])
    expect(top[0]).toMatchObject({ visitCount: 40, typedCount: 12, lastVisitAt: now - DAY })
    expect(top[0]!.frecency).toBeGreaterThan(top[1]!.frecency)
    const visitsBefore = (db.raw.prepare('SELECT COUNT(*) AS n FROM visits').get() as { n: number }).n
    const frecBefore = top[0]!.frecency

    runImport(db, { browser: 'chrome', profileId: 'Default', bookmarks: true, history: true, dir, now })
    const again = db.history.topByFrecency(10)
    expect(again).toHaveLength(2)
    expect(again[0]).toMatchObject({ visitCount: 40, frecency: frecBefore })
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM visits').get() as { n: number }).n).toBe(visitsBefore)
    expect(db.bookmarks.count()).toEqual({ bookmarks: 3, folders: 3 })
  })
  it('respects the bookmarks/history choices and reports an unknown profile', () => {
    const p = join(dir, 'Default')
    makeHistory(p, now)
    writeFileSync(join(p, 'Bookmarks'), JSON.stringify(bookmarksJson))
    expect(runImport(db, { browser: 'chrome', profileId: 'Default', bookmarks: true, history: false, dir })).toMatchObject({ ok: true, bookmarks: 3, history: 0 })
    expect(db.history.topByFrecency(5)).toHaveLength(0)
    const bad = runImport(db, { browser: 'chrome', profileId: 'Profile 9', bookmarks: true, history: true, dir })
    expect(bad.ok).toBe(false)
    expect(bad.error).toBeTruthy()
  })
  it('a corrupt History file reports an error but still imports bookmarks', () => {
    const p = join(dir, 'Default')
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'History'), 'not a database')
    writeFileSync(join(p, 'Bookmarks'), JSON.stringify(bookmarksJson))
    const r = runImport(db, { browser: 'chrome', profileId: 'Default', bookmarks: true, history: true, dir })
    expect(r.ok).toBe(true)
    expect(r.bookmarks).toBe(3)
    expect(r.error).toMatch(/History could not be read/)
  })
})

describe('onboardingSteps', () => {
  it('hides the default-browser step unless available (packaged builds only)', () => {
    expect(onboardingSteps(false)).toEqual(['name', 'import', 'spaces', 'music'])
    expect(onboardingSteps(true).at(-1)).toBe('browser')
  })
})

describe('other Chromium browsers (Vivaldi first)', () => {
  it('resolves each browser folder and honours LUMEN_<ID>_DIR', () => {
    expect(browserUserDataDir('vivaldi', {}, 'darwin', '/Users/a')).toBe('/Users/a/Library/Application Support/Vivaldi')
    expect(browserUserDataDir('brave', {}, 'darwin', '/Users/a')).toBe('/Users/a/Library/Application Support/BraveSoftware/Brave-Browser')
    expect(browserUserDataDir('edge', {}, 'linux', '/home/a')).toBe('/home/a/.config/microsoft-edge')
    expect(browserUserDataDir('vivaldi', { LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\U')).toContain('Vivaldi')
    expect(browserUserDataDir('vivaldi', { LUMEN_VIVALDI_DIR: '/fx' }, 'darwin', '/Users/a')).toBe('/fx')
  })
  it('never points at a real profile under LUMEN_TEST unless overridden', () => {
    expect(browserUserDataDir('vivaldi', { LUMEN_TEST: '1' }, 'darwin', '/Users/a')).toBeNull()
    expect(browserUserDataDir('vivaldi', { LUMEN_TEST: '1', LUMEN_VIVALDI_DIR: '/fx' }, 'darwin', '/Users/a')).toBe('/fx')
  })
  it('skips Vivaldi trash and Partner speed dials, keeps the user Speed Dial, and prefixes ids with the browser', () => {
    const rows = parseChromeBookmarks(
      {
        roots: {
          bookmark_bar: {
            id: '1',
            type: 'folder',
            name: 'Bookmarks',
            children: [
              { id: '2', type: 'folder', name: 'Speed Dial', meta_info: { Speeddial: 'true' }, children: [{ id: '3', type: 'url', name: 'Mine', url: 'https://mine.example/' }] },
              { id: '4', type: 'folder', name: 'Partners', meta_info: { Partner: 'abc', Speeddial: 'true' }, children: [{ id: '5', type: 'url', name: 'Ad', url: 'https://sponsor.example/' }] },
              { id: '6', type: 'url', name: 'Sponsored', url: 'https://sponsor2.example/', meta_info: { Partner: 'x' } },
            ],
          },
          trash: { id: '9', type: 'folder', name: 'Trash', children: [{ id: '10', type: 'url', name: 'Old', url: 'https://deleted.example/' }] },
        },
      },
      'Default',
      'vivaldi',
    )
    const urls = rows.filter((r) => r.kind === 'url').map((r) => r.url)
    expect(urls).toEqual(['https://mine.example/'])
    expect(rows.every((r) => r.id.startsWith('vivaldi:Default:'))).toBe(true)
  })
  it('lists only installed browsers with profiles, in Vivaldi-first order, and imports from the chosen one', () => {
    const viv = mkdtempSync(join(tmpdir(), 'lumen-viv-'))
    mkdirSync(join(viv, 'Default'))
    writeFileSync(
      join(viv, 'Default', 'Bookmarks'),
      JSON.stringify({ roots: { bookmark_bar: { id: '1', type: 'folder', children: [{ id: '2', type: 'url', name: 'V', url: 'https://v.example/' }] } } }),
    )
    mkdirSync(join(dir, 'Default'))
    writeFileSync(join(dir, 'Default', 'Bookmarks'), JSON.stringify(bookmarksJson))
    const sources = importSources((id) => (id === 'vivaldi' ? viv : id === 'chrome' ? dir : null))
    expect(sources.map((s) => s.id)).toEqual(['vivaldi', 'chrome'])
    const r = runImport(db, { browser: 'vivaldi', profileId: 'Default', bookmarks: true, history: false, dir: viv })
    expect(r).toMatchObject({ ok: true, bookmarks: 1, history: 0 })
    expect(runImport(db, { browser: 'vivaldi', profileId: 'Profile 7', bookmarks: true, history: true, dir: viv }).error).toBe('That Vivaldi profile was not found.')
    rmSync(viv, { recursive: true, force: true })
  })
})

describe("Vivaldi Trash (opt-in)", () => {
  const json = {
    roots: {
      bookmark_bar: { id: '1', type: 'folder', children: [{ id: '2', type: 'url', name: 'Live', url: 'https://live.example/' }] },
      trash: {
        id: '9',
        type: 'folder',
        name: 'Trash',
        children: [
          { id: '10', type: 'url', name: 'Old', url: 'https://old.example/' },
          { id: '11', type: 'folder', name: 'Old folder', children: [{ id: '12', type: 'url', name: 'Older', url: 'https://older.example/' }] },
          { id: '13', type: 'folder', name: 'Partners', meta_info: { Partner: 'p' }, children: [{ id: '14', type: 'url', name: 'Ad', url: 'https://ad.example/' }] },
        ],
      },
    },
  }
  it('is skipped by default', () => {
    expect(parseChromeBookmarks(json, 'Default', 'vivaldi').filter((r) => r.kind === 'url').map((r) => r.url)).toEqual(['https://live.example/'])
  })
  it('when included, lands in one "Imported from Vivaldi" folder with its subfolders, Partner items still skipped', () => {
    const rows = parseChromeBookmarks(json, 'Default', 'vivaldi', { includeTrash: true })
    const folder = rows.find((r) => r.kind === 'folder' && r.title === VIVALDI_TRASH_FOLDER)!
    expect(folder.parentId).toBeNull()
    const inTrash = (id: string | null): boolean => id === folder.id || (!!id && inTrash(rows.find((r) => r.id === id)?.parentId ?? null))
    expect(rows.filter((r) => r.kind === 'url' && inTrash(r.parentId)).map((r) => r.url)).toEqual(['https://old.example/', 'https://older.example/'])
    expect(rows.some((r) => r.url === 'https://ad.example/')).toBe(false)
  })
  it('counts Trash links for the checkbox label', () => {
    mkdirSync(join(dir, 'V'))
    writeFileSync(join(dir, 'V', 'Bookmarks'), JSON.stringify(json))
    expect(countTrashBookmarks(join(dir, 'V'))).toBe(2)
    expect(countTrashBookmarks(join(dir, 'nope'))).toBe(0)
  })
})
