/**
 * Chrome import: bookmarks (JSON) and history (SQLite copy). No Electron imports.
 * Passwords and cookies are never read. Parsing/mapping is pure; file access is at the edges.
 */
import BetterSqlite3 from 'better-sqlite3'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChromeProfileInfo } from '../../shared/onboarding'

export const CHROME_EPOCH_OFFSET_MS = 11_644_473_600_000
/** Visits sampled per URL (matches FRECENCY_SAMPLE_SIZE). */
export const IMPORT_VISITS_PER_URL = 10
/** Safety cap on imported history rows (most-visited first). */
export const IMPORT_HISTORY_LIMIT = 50_000

/** Chrome stores microseconds since 1601-01-01 UTC. */
export function chromeTimeToMs(us: number): number {
  if (!Number.isFinite(us) || us <= 0) return 0
  return Math.max(0, Math.round(us / 1000 - CHROME_EPOCH_OFFSET_MS))
}

/** Where Chrome keeps its data. `LUMEN_CHROME_DIR` overrides it (tests never touch the real profile). */
export function chromeUserDataDir(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, home: string = homedir()): string {
  if (env.LUMEN_CHROME_DIR) return env.LUMEN_CHROME_DIR
  switch (platform) {
    case 'darwin':
      return join(home, 'Library', 'Application Support', 'Google', 'Chrome')
    case 'win32':
      return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')
    default:
      return join(home, '.config', 'google-chrome')
  }
}

// ── profiles ────────────────────────────────────────────────────────────────

const PROFILE_DIR = /^(Default|Profile \d+)$/

function profileOrder(id: string): number {
  return id === 'Default' ? 0 : Number(id.replace('Profile ', '')) || 1e6
}

/** Profiles that hold a Bookmarks or History file. Names come from Local State when readable. */
export function detectProfiles(dir: string): ChromeProfileInfo[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  let names: Record<string, string> = {}
  try {
    const state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8')) as { profile?: { info_cache?: Record<string, { name?: unknown }> } }
    const cache = state.profile?.info_cache ?? {}
    names = Object.fromEntries(Object.entries(cache).flatMap(([k, v]) => (typeof v?.name === 'string' && v.name ? [[k, v.name]] : [])))
  } catch {
    /* no Local State: fall back to directory names */
  }
  const out: ChromeProfileInfo[] = []
  for (const id of entries.filter((e) => PROFILE_DIR.test(e)).sort((a, b) => profileOrder(a) - profileOrder(b))) {
    const p = join(dir, id)
    try {
      if (!statSync(p).isDirectory()) continue
    } catch {
      continue
    }
    const hasBookmarks = existsSync(join(p, 'Bookmarks'))
    const hasHistory = existsSync(join(p, 'History'))
    if (!hasBookmarks && !hasHistory) continue
    out.push({ id, name: names[id] ?? id, hasBookmarks, hasHistory })
  }
  return out
}

// ── bookmarks ───────────────────────────────────────────────────────────────

export interface ImportedBookmark {
  /** Stable across re-imports: `chrome:<profile>:<chrome id>`. */
  id: string
  parentId: string | null
  kind: 'url' | 'folder'
  title: string
  url: string | null
  order: number
  addedAt: number
}

interface ChromeNode {
  id?: unknown
  type?: unknown
  name?: unknown
  url?: unknown
  date_added?: unknown
  children?: unknown
}

const ROOT_TITLES: Record<string, string> = {
  bookmark_bar: 'Bookmarks bar',
  other: 'Other bookmarks',
  synced: 'Mobile bookmarks',
}

const isWebUrl = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)

/**
 * Flatten Chrome's Bookmarks JSON into rows that keep the folder tree. Only http(s) links are kept
 * (bookmarklets and chrome:// are dropped); folders left with no links are dropped. Never throws.
 */
export function parseChromeBookmarks(json: unknown, profileId = 'Default'): ImportedBookmark[] {
  const roots = (json as { roots?: Record<string, ChromeNode> } | null)?.roots
  if (!roots || typeof roots !== 'object') return []
  const out: ImportedBookmark[] = []
  const used = new Set<string>()

  const uniqueId = (raw: unknown, path: string): string => {
    let id = `chrome:${profileId}:${typeof raw === 'string' || typeof raw === 'number' ? raw : path}`
    while (used.has(id)) id += '_'
    used.add(id)
    return id
  }

  // Returns the number of links kept below (and including) this node; rolls back an empty folder.
  const walk = (node: ChromeNode, parentId: string | null, order: number, path: string, title?: string): number => {
    if (!node || typeof node !== 'object') return 0
    if (node.type === 'url' || (node.type === undefined && typeof node.url === 'string')) {
      if (!isWebUrl(node.url)) return 0
      out.push({
        id: uniqueId(node.id, path),
        parentId,
        kind: 'url',
        title: typeof node.name === 'string' ? node.name.trim() : '',
        url: node.url,
        order,
        addedAt: chromeTimeToMs(Number(node.date_added)),
      })
      return 1
    }
    if (!Array.isArray(node.children)) return 0
    const mark = out.length
    const id = uniqueId(node.id, path)
    out.push({
      id,
      parentId,
      kind: 'folder',
      title: title ?? (typeof node.name === 'string' ? node.name.trim() : ''),
      url: null,
      order,
      addedAt: chromeTimeToMs(Number(node.date_added)),
    })
    let kept = 0
    let i = 0
    for (const child of node.children as ChromeNode[]) {
      const n = walk(child, id, i, `${path}/${i}`)
      if (n > 0) i++
      kept += n
    }
    if (kept === 0) {
      out.length = mark
      used.delete(id)
    }
    return kept
  }

  let order = 0
  for (const key of Object.keys(ROOT_TITLES)) {
    const root = roots[key]
    if (root && walk(root, null, order, key, ROOT_TITLES[key]) > 0) order++
  }
  return out
}

export function readChromeBookmarks(profileDir: string, profileId: string): ImportedBookmark[] {
  try {
    return parseChromeBookmarks(JSON.parse(readFileSync(join(profileDir, 'Bookmarks'), 'utf8')), profileId)
  } catch {
    return []
  }
}

// ── history ─────────────────────────────────────────────────────────────────

export interface ChromeUrlRow {
  url: string
  title: string | null
  visit_count: number
  typed_count: number
  last_visit_time: number
}
export interface ChromeVisitRow {
  url: string
  visit_time: number
  transition: number
}
export interface ImportedHistory {
  url: string
  title: string
  visitCount: number
  typedCount: number
  lastVisitAt: number
  visits: { at: number; typed: boolean }[]
}

/** Chrome's low byte of `transition`: 1 = TYPED. */
const TRANSITION_TYPED = 1

/** Map Chrome `urls` + sampled `visits` rows to Lumen history entries (http/https only). */
export function mapChromeHistory(urls: ChromeUrlRow[], visits: ChromeVisitRow[]): ImportedHistory[] {
  const byUrl = new Map<string, { at: number; typed: boolean }[]>()
  for (const v of visits) {
    const list = byUrl.get(v.url) ?? []
    if (list.length < IMPORT_VISITS_PER_URL) list.push({ at: chromeTimeToMs(v.visit_time), typed: (v.transition & 0xff) === TRANSITION_TYPED })
    byUrl.set(v.url, list)
  }
  const out: ImportedHistory[] = []
  for (const u of urls) {
    if (!isWebUrl(u.url)) continue
    const lastVisitAt = chromeTimeToMs(u.last_visit_time)
    const sample = byUrl.get(u.url) ?? []
    // A row with no sampled visits still gets one synthetic visit at its last-visit time so frecency works.
    const sampled = sample.length > 0 ? sample : lastVisitAt > 0 ? [{ at: lastVisitAt, typed: u.typed_count > 0 }] : []
    out.push({
      url: u.url,
      title: (u.title ?? '').trim(),
      visitCount: Math.max(1, Math.round(u.visit_count) || 1),
      typedCount: Math.max(0, Math.round(u.typed_count) || 0),
      lastVisitAt,
      visits: sampled,
    })
  }
  return out
}

/**
 * Read history from a COPY of Chrome's History file (Chrome keeps the original locked), opened
 * read-only. The copy is deleted afterwards.
 */
export function readChromeHistory(profileDir: string, limit = IMPORT_HISTORY_LIMIT): ImportedHistory[] {
  const src = join(profileDir, 'History')
  if (!existsSync(src)) return []
  const work = mkdtempSync(join(tmpdir(), 'lumen-chrome-'))
  try {
    const copy = join(work, 'History')
    copyFileSync(src, copy)
    for (const ext of ['-wal']) if (existsSync(src + ext)) copyFileSync(src + ext, copy + ext)
    const db = new BetterSqlite3(copy, { readonly: true, fileMustExist: true })
    try {
      const urls = db
        .prepare('SELECT url, title, visit_count, typed_count, last_visit_time FROM urls WHERE hidden = 0 AND visit_count > 0 ORDER BY visit_count DESC, last_visit_time DESC LIMIT ?')
        .all(limit) as ChromeUrlRow[]
      const visits = db
        .prepare(
          `SELECT u.url AS url, v.visit_time AS visit_time, v.transition AS transition FROM (
             SELECT url, visit_time, transition, ROW_NUMBER() OVER (PARTITION BY url ORDER BY visit_time DESC) AS rn FROM visits
           ) v JOIN urls u ON u.id = v.url WHERE v.rn <= ?`,
        )
        .all(IMPORT_VISITS_PER_URL) as ChromeVisitRow[]
      return mapChromeHistory(urls, visits)
    } finally {
      db.close()
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
