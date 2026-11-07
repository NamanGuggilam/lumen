import { join } from 'node:path'
import type { ChromeImportResult, OnboardingInfo } from '../../shared/onboarding'
import type { Db } from '../db'
import { chromeUserDataDir, detectProfiles, readChromeBookmarks, readChromeHistory } from './chrome'

export function chromeInfo(dir = chromeUserDataDir()): OnboardingInfo['chrome'] {
  const profiles = detectProfiles(dir)
  return { found: profiles.length > 0, profiles }
}

/** Import one Chrome profile into Lumen. Only bookmarks and history are read, never passwords or cookies. */
export function runChromeImport(
  db: Db,
  opts: { profileId: string; bookmarks: boolean; history: boolean; dir?: string; now?: number },
): ChromeImportResult {
  const dir = opts.dir ?? chromeUserDataDir()
  const profile = detectProfiles(dir).find((p) => p.id === opts.profileId)
  if (!profile) return { ok: false, bookmarks: 0, folders: 0, history: 0, error: 'That Chrome profile was not found.' }
  const profileDir = join(dir, profile.id)
  const result: ChromeImportResult = { ok: true, bookmarks: 0, folders: 0, history: 0 }
  const errors: string[] = []
  const now = opts.now ?? Date.now()

  if (opts.bookmarks) {
    const rows = readChromeBookmarks(profileDir, profile.id)
    db.bookmarks.upsertMany(rows.map((r) => ({ ...r, source: 'chrome' })))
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
