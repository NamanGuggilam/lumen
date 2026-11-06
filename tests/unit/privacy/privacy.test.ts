import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { clearBrowsingData, rangeStart } from '../../../src/main/privacy/clearData'
import { ContentBlocker, type RequestDetails } from '../../../src/main/privacy/contentBlocker'
import { sanitizeFilename, splitExtension, uniqueFilename } from '../../../src/main/privacy/downloads'
import { exceptionFilters, hostMatchesException, normalizeExceptions, normalizeHost } from '../../../src/main/privacy/hosts'
import { listPermissions } from '../../../src/main/privacy/permissions'

describe('hosts', () => {
  it('normalizes', () => {
    expect(normalizeHost(' https://WWW.Example.com:8080/x?y ')).toBe('www.example.com')
    expect(normalizeHost('*.example.com')).toBe('example.com')
    expect(normalizeHost('example.com:443/path')).toBe('example.com')
    expect(normalizeHost('not a host!')).toBe('')
    expect(normalizeExceptions(['A.com', 'a.com', '', 'b.com'])).toEqual(['a.com', 'b.com'])
  })
  it('matches equal host and subdomains only', () => {
    const ex = ['example.com']
    expect(hostMatchesException('example.com', ex)).toBe(true)
    expect(hostMatchesException('a.b.example.com', ex)).toBe(true)
    expect(hostMatchesException('notexample.com', ex)).toBe(false)
    expect(hostMatchesException('example.com.evil.net', ex)).toBe(false)
    expect(hostMatchesException('', ex)).toBe(false)
  })
  it('generates allow filters', () => {
    expect(exceptionFilters(['https://a.com/x', 'junk!'])).toEqual(['@@||a.com^$document'])
  })
})

describe('downloads filenames', () => {
  it('uniquifies', () => {
    const taken = new Set(['a.txt', 'a (1).txt', 'x.tar.gz', 'noext'])
    expect(uniqueFilename('b.txt', (n) => taken.has(n))).toBe('b.txt')
    expect(uniqueFilename('a.txt', (n) => taken.has(n))).toBe('a (2).txt')
    expect(uniqueFilename('x.tar.gz', (n) => taken.has(n))).toBe('x (1).tar.gz')
    expect(uniqueFilename('noext', (n) => taken.has(n))).toBe('noext (1)')
  })
  it('sanitizes and splits', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeFilename('..')).toBe('download')
    expect(sanitizeFilename('a:b?.txt')).toBe('a_b_.txt')
    expect(splitExtension('.bashrc')).toEqual(['.bashrc', ''])
  })
})

describe('clearBrowsingData', () => {
  let db: Db
  const NOW = 10_000_000_000
  const H = 3_600_000
  beforeEach(() => {
    db = openDatabase(':memory:')
    db.history.recordVisit({ url: 'https://old.com/', title: 'old', typed: false, at: NOW - 30 * 24 * H })
    db.history.recordVisit({ url: 'https://mixed.com/', title: 'mixed', typed: true, at: NOW - 30 * 24 * H })
    db.history.recordVisit({ url: 'https://mixed.com/', title: 'mixed', typed: false, at: NOW - 0.5 * H })
    db.history.recordVisit({ url: 'https://new.com/', title: 'new', typed: false, at: NOW - 0.2 * H })
    db.raw.prepare('INSERT INTO spaces (id, name, color, sort_order, created_at, partition) VALUES (?,?,?,?,?,?)').run('s', 'S', '#000', 0, 1, 'persist:s')
  })
  afterEach(() => db.close())

  const opts = (o: object) => ({ history: false, cookies: false, cache: false, archive: false, range: 'hour' as const, ...o })
  const urls = () => (db.raw.prepare('SELECT url FROM history ORDER BY url').all() as { url: string }[]).map((r) => r.url)

  it('range math', () => {
    expect(rangeStart('hour', 1_000_000_000)).toBe(1_000_000_000 - H)
    expect(rangeStart('week', 1_000_000_000)).toBe(1_000_000_000 - 7 * 24 * H)
    expect(rangeStart('all', 1)).toBeNull()
  })

  it('last hour removes only recent visits and recomputes survivors', async () => {
    const r = await clearBrowsingData(opts({ history: true }), { db, sessions: () => [], now: () => NOW })
    expect(r.historyRemoved).toBe(1)
    expect(urls()).toEqual(['https://mixed.com/', 'https://old.com/'])
    const mixed = db.raw.prepare("SELECT * FROM history WHERE url='https://mixed.com/'").get() as Record<string, number>
    expect(mixed.visit_count).toBe(1)
    expect(mixed.typed_count).toBe(1)
    expect(mixed.last_visit_at).toBe(NOW - 30 * 24 * H)
    expect(db.history.search('new', 5)).toEqual([]) // FTS stays consistent
    expect(db.history.search('mixed', 5)).toHaveLength(1)
  })

  it('all clears history; archive honors range', async () => {
    const ins = db.raw.prepare("INSERT INTO archived_tabs (id, space_id, url, title, archived_at, reason) VALUES (?,?,?,?,?,'auto')")
    ins.run('a', 's', 'https://a', 'a', NOW - 2 * H)
    ins.run('b', 's', 'https://b', 'b', NOW - 0.1 * H)
    const r1 = await clearBrowsingData(opts({ archive: true }), { db, sessions: () => [], now: () => NOW })
    expect(r1.archiveRemoved).toBe(1)
    const r2 = await clearBrowsingData(opts({ history: true, archive: true, range: 'all' }), { db, sessions: () => [], now: () => NOW })
    expect(r2.historyRemoved).toBe(3)
    expect(urls()).toEqual([])
    expect(db.raw.prepare('SELECT COUNT(*) n FROM archived_tabs').get()).toEqual({ n: 0 })
  })

  it('clears every session and reports unhonored ranges', async () => {
    const mk = () => ({ clearStorageData: vi.fn(async () => {}), clearAuthCache: vi.fn(async () => {}), clearCache: vi.fn(async () => {}) })
    const a = mk(), b = mk()
    const r = await clearBrowsingData(opts({ cookies: true, cache: true }), { db, sessions: () => [a, b] as never, now: () => NOW })
    for (const s of [a, b]) {
      expect(s.clearStorageData).toHaveBeenCalledOnce()
      expect(s.clearAuthCache).toHaveBeenCalledOnce()
      expect(s.clearCache).toHaveBeenCalledOnce()
    }
    expect(r.cookiesRangeHonored).toBe(false)
    expect(r.cacheRangeHonored).toBe(false)
  })
})

describe('ContentBlocker', () => {
  const engine = () =>
    ElectronBlocker.parse(['||ads.example.net^', '||tracker.test^$third-party'].join('\n'), {
      loadCosmeticFilters: false,
      loadCSPFilters: false,
    })
  const req = (url: string, page: string, extra: Partial<RequestDetails> = {}): RequestDetails => ({
    id: 1, url, resourceType: 'script', referrer: '', webContents: { getURL: () => page }, ...extra,
  })
  let b: ContentBlocker
  beforeEach(() => {
    b = new ContentBlocker({ cacheDir: '/nonexistent' })
  })

  it('passes everything until ready', () => {
    expect(b.status().ready).toBe(false)
    expect(b.decide(req('https://ads.example.net/x.js', 'https://site.com/'))).toEqual({})
  })

  it('blocks, counts, toggles and honors exceptions', () => {
    b.useEngine(engine())
    expect(b.status()).toMatchObject({ enabled: true, ready: true, blockedTotal: 0 })
    const ad = req('https://ads.example.net/x.js', 'https://site.com/')
    expect(b.decide(ad)).toEqual({ cancel: true })
    expect(b.decide(req('https://tracker.test/p.js', 'https://site.com/'))).toEqual({ cancel: true })
    expect(b.decide(req('https://tracker.test/p.js', 'https://tracker.test/'))).toEqual({}) // first party
    expect(b.decide(req('https://site.com/app.js', 'https://site.com/'))).toEqual({})
    expect(b.status().blockedTotal).toBe(2)

    b.setExceptions(['Site.com'])
    expect(b.decide(ad)).toEqual({})
    expect(b.decide(req(ad.url, 'https://sub.site.com/p'))).toEqual({})
    expect(b.decide(req(ad.url, 'https://othersite.com/'))).toEqual({ cancel: true })
    // frame host counts when webContents URL is unavailable
    expect(b.decide({ ...ad, webContents: null, frame: { url: 'https://x.com/', top: { url: 'https://site.com/' } } })).toEqual({})

    b.setExceptions([])
    b.setEnabled(false)
    expect(b.decide(ad)).toEqual({})
    expect(b.status().enabled).toBe(false)
    b.setEnabled(true)
    expect(b.decide(ad)).toEqual({ cancel: true })
    expect(b.decide({ ...ad, resourceType: 'mainFrame' })).toEqual({})
  })
})

describe('ContentBlocker disk cache', () => {
  it('downloads once, then works offline from the cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lumen-adblock-'))
    const fetchOnce = vi.fn(async (url: string) => ({
      text: async () => (url.includes('list') ? '||ads.example.net^' : '{"resources":[]}'),
      arrayBuffer: async () => new ArrayBuffer(0),
      json: async () => ({}),
    }))
    const a = new ContentBlocker({ cacheDir: dir, fetch: fetchOnce, lists: ['https://x/list.txt'] })
    await a.load()
    expect(a.status().ready).toBe(true)
    expect(a.status().error).toBeUndefined()
    expect(a.decide({ id: 1, url: 'https://ads.example.net/a.js', resourceType: 'script', referrer: '', webContents: { getURL: () => 'https://s.com/' } })).toEqual({ cancel: true })
    const calls = fetchOnce.mock.calls.length
    const offline = vi.fn(async () => { throw new Error('offline') })
    const b = new ContentBlocker({ cacheDir: dir, fetch: offline as never, lists: ['https://x/list.txt'] })
    await b.load()
    expect(offline).not.toHaveBeenCalled() // fresh cache: no network
    expect(b.status().ready).toBe(true)
    expect(calls).toBeGreaterThan(0)
    // stale cache + failing network: keeps serving cached engine
    const c = new ContentBlocker({ cacheDir: dir, fetch: offline as never, lists: ['https://x/list.txt'], refreshMs: 0 })
    await c.load()
    expect(c.status().ready).toBe(true)
    expect(c.status().error).toMatch(/Using cached/)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('permissions', () => {
  it('is empty until Phase 6', () => expect(listPermissions()).toEqual([]))
})
