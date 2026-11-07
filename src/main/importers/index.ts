import { join } from 'node:path'
import { IMPORT_BROWSERS, type BrowserId, type ChromeImportResult, type ImportSource } from '../../shared/onboarding'
import type { Db } from '../db'
import { browserUserDataDir, detectProfiles, readChromeBookmarks, readChromeHistory } from './chrome'

/** Installed Chromium-based browsers with an importable profile, Vivaldi first. */
export function importSources(dirOf: (id: BrowserId) => string | null = (id) => browserUserDataDir(id)): ImportSource[] {
  const out: ImportSource[] = []
  for (const b of IMPORT_BROWSERS) {
    const dir = dirOf(b.id)
    if (!dir) continue
    const profiles = detectProfiles(dir)
    if (profiles.length) out.push({ id: b.id, name: b.name, profiles })
  }
  return out
}

/** Import one browser profile into Lumen. Only bookmarks and history are read, never passwords or cookies. */
export function runImport(
  db: Db,
  opts: { browser: BrowserId; profileId: string; bookmarks: boolean; history: boolean; includeTrash?: boolean; dir?: string; now?: number },
): ChromeImportResult {
  const name = IMPORT_BROWSERS.find((b) => b.id === opts.browser)?.name ?? 'browser'
  const dir = opts.dir ?? browserUserDataDir(opts.browser)
  const profile = dir ? detectProfiles(dir).find((p) => p.id === opts.profileId) : undefined
  if (!dir || !profile) return { ok: false, bookmarks: 0, folders: 0, history: 0, error: `That ${name} profile was not found.` }
  const profileDir = join(dir, profile.id)
  const result: ChromeImportResult = { ok: true, bookmarks: 0, folders: 0, history: 0 }
  const errors: string[] = []
  const now = opts.now ?? Date.now()

  if (opts.bookmarks) {
    const rows = readChromeBookmarks(profileDir, profile.id, opts.browser, { includeTrash: !!opts.includeTrash })
    db.bookmarks.upsertMany(rows.map((r) => ({ ...r, source: opts.browser })))
    result.bookmarks = rows.filter((r) => r.kind === 'url').length
    result.folders = rows.filter((r) => r.kind === 'folder').length
  }
  if (opts.history) {
    try {
      result.history = db.history.importMany(readChromeHistory(profileDir), now)
    } catch (e) {
      errors.push(`History could not be read (${e instanceof Error ? e.message : 'unknown error'}).`)
    }
  }
  if (errors.length) {
    result.error = errors.join(' ')
    result.ok = result.bookmarks > 0
  }
  return result
}
