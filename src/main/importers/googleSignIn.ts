/**
 * "Import Google sign-in": copy a source browser profile's Google cookies into a Lumen profile's session.
 * Only google.com / youtube.com cookies are read; keys and values stay in memory and are never logged.
 */
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Session } from 'electron'
import {
  GOOGLE_IMPORT_BROWSERS,
  GOOGLE_IMPORT_BROWSER_NAMES,
  SAFE_STORAGE_SERVICE,
  keychainErrorMessage,
  type GoogleImportBrowser,
  type GoogleImportProfile,
  type GoogleImportResult,
  type GoogleImportSource,
} from '../../shared/googleImport'
import { browserUserDataDir } from './chrome'
import { cookieDbPath, deriveKey, readGoogleCookieRows, toSetDetails } from './googleCookies'

/** Time to wait for the owner to answer macOS's own Keychain prompt. */
export const KEYCHAIN_TIMEOUT_MS = 120_000

/** Ask the Keychain for a browser's Safe Storage password (execFile, never a shell). Test override only under LUMEN_TEST. */
export function readSafeStoragePassword(browser: GoogleImportBrowser, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (env.LUMEN_TEST && env.LUMEN_TEST_SAFE_STORAGE_PASSWORD !== undefined) return Promise.resolve(env.LUMEN_TEST_SAFE_STORAGE_PASSWORD)
  return new Promise((resolve, reject) => {
    execFile('security', ['find-generic-password', '-w', '-s', SAFE_STORAGE_SERVICE[browser]], { timeout: KEYCHAIN_TIMEOUT_MS, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) {
        const e = err as NodeJS.ErrnoException & { killed?: boolean }
        return reject(new Error(keychainErrorMessage(browser, { code: e.code, killed: e.killed, stderr })))
      }
      resolve(stdout.replace(/\r?\n$/, ''))
    })
  })
}

/** Profile display names from Local State (info_cache). */
function profileNames(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const state = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8')) as { profile?: { info_cache?: Record<string, { name?: unknown }> } }
    for (const [k, v] of Object.entries(state.profile?.info_cache ?? {})) if (typeof v?.name === 'string' && v.name) out.set(k, v.name)
  } catch {
    /* no Local State: directory names are used */
  }
  return out
}

/** Profile folders that hold a cookie DB, named from Local State when possible. */
function cookieProfiles(dir: string): GoogleImportProfile[] {
  const names = profileNames(dir)
  let entries: string[] = []
  try {
    entries = readdirSync(dir).filter((e) => /^(Default|Profile \d+)$/.test(e))
  } catch {
    return []
  }
  const order = (id: string) => (id === 'Default' ? 0 : Number(id.replace('Profile ', '')) || 1e6)
  const out: GoogleImportProfile[] = []
  for (const id of entries.sort((a, b) => order(a) - order(b))) {
    const p = join(dir, id)
    try {
      if (!statSync(p).isDirectory() || !cookieDbPath(p)) continue
    } catch {
      continue
    }
    const email = readAccountEmail(p)
    out.push({ id, name: names.get(id) ?? id, ...(email ? { email } : {}) })
  }
  return out
}

/** The signed-in Google account in a profile's Preferences (account_info), if any. */
export function readAccountEmail(profileDir: string): string | undefined {
  try {
    const prefs = JSON.parse(readFileSync(join(profileDir, 'Preferences'), 'utf8')) as { account_info?: { email?: unknown }[] }
    const e = prefs.account_info?.find((a) => typeof a?.email === 'string' && a.email)?.email
    return typeof e === 'string' ? e : undefined
  } catch {
    return undefined
  }
}

/** Vivaldi / Chrome installs with at least one profile that has cookies. */
export function googleImportSources(dirOf: (id: GoogleImportBrowser) => string | null = (id) => browserUserDataDir(id)): GoogleImportSource[] {
  const out: GoogleImportSource[] = []
  for (const id of GOOGLE_IMPORT_BROWSERS) {
    const dir = dirOf(id)
    if (!dir || !existsSync(dir)) continue
    const profiles = cookieProfiles(dir)
    if (profiles.length) out.push({ id, name: GOOGLE_IMPORT_BROWSER_NAMES[id], profiles })
  }
  return out
}

export interface GoogleImportOptions {
  browser: GoogleImportBrowser
  sourceProfile: string
  target: Pick<Session, 'cookies'>
  dir?: string | null
  password?: () => Promise<string>
  now?: () => number
  /** 'google' (default): Google/YouTube sign-in only. 'all': every site's cookies (all your sign-ins). */
  scope?: 'google' | 'all'
}

export async function importGoogleSignIn(o: GoogleImportOptions): Promise<GoogleImportResult> {
  const name = GOOGLE_IMPORT_BROWSER_NAMES[o.browser]
  const dir = o.dir === undefined ? browserUserDataDir(o.browser) : o.dir
  const profile = dir ? cookieProfiles(dir).find((p) => p.id === o.sourceProfile) : undefined
  if (!dir || !profile) return { ok: false, imported: 0, error: `That ${name} profile was not found.` }
  const dbPath = cookieDbPath(join(dir, profile.id))
  if (!dbPath) return { ok: false, imported: 0, error: `${name} has no cookies for that profile.` }

  let password: string
  try {
    password = await (o.password ?? (() => readSafeStoragePassword(o.browser)))()
  } catch (e) {
    return { ok: false, imported: 0, error: e instanceof Error ? e.message : `Could not read ${name}'s key.` }
  }

  let key = deriveKey(password)
  try {
    const { rows, metaVersion } = readGoogleCookieRows(dbPath, o.scope ?? 'google')
    const now = (o.now ?? Date.now)() / 1000
    let imported = 0
    for (const row of rows) {
      const d = toSetDetails(row, key, metaVersion, now)
      if (!d) continue
      try {
        await o.target.cookies.set(d)
        imported++
      } catch {
        /* a cookie Chromium refuses to set is skipped */
      }
    }
    await o.target.cookies.flushStore()
    if (imported === 0)
      return { ok: false, imported: 0, error: o.scope === 'all' ? `No sign-ins found in that ${name} profile.` : `No Google sign-in found in that ${name} profile. Sign in there first, then try again.` }
    return { ok: true, imported, ...(profile.email ? { email: profile.email } : {}) }
  } catch (e) {
    return { ok: false, imported: 0, error: `Could not read ${name}'s cookies (${e instanceof Error ? e.message : 'unknown error'}).` }
  } finally {
    key.fill(0)
    key = Buffer.alloc(0)
  }
}
