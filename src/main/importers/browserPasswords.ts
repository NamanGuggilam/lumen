/**
 * Import saved passwords from Vivaldi / Chrome (macOS). The browser's "Login Data" SQLite file is copied to a temp
 * folder (deleted afterwards), its passwords decrypted with the browser's Safe Storage key from the Keychain
 * (macOS asks the owner), and the logins go straight into Lumen's encrypted store. Nothing is logged or written
 * in plaintext.
 */
import BetterSqlite3 from 'better-sqlite3'
import { createDecipheriv } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GOOGLE_IMPORT_BROWSERS, GOOGLE_IMPORT_BROWSER_NAMES, type GoogleImportBrowser, type GoogleImportSource } from '../../shared/googleImport'
import { cleanEntry, loginOrigin, type LoginEntry, type PasswordImportResult } from '../../shared/passwords'
import type { PasswordStore } from '../passwords/store'
import { browserUserDataDir } from './chrome'
import { deriveKey } from './googleCookies'
import { readSafeStoragePassword } from './googleSignIn'

const IV = Buffer.alloc(16, 0x20)
const LOGIN_FILES = ['Login Data', 'Login Data For Account']

/** Decrypt one Chromium (macOS) password value: "v10" + AES-128-CBC. Null when it cannot be decrypted. */
export function decryptPasswordValue(enc: Buffer, key: Buffer): string | null {
  if (enc.length < 3 + 16 || enc.subarray(0, 3).toString() !== 'v10') return null
  try {
    const d = createDecipheriv('aes-128-cbc', key, IV)
    return Buffer.concat([d.update(enc.subarray(3)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Browser profiles that have saved logins. */
export function passwordImportSources(dirOf: (id: GoogleImportBrowser) => string | null = (id) => browserUserDataDir(id)): GoogleImportSource[] {
  const out: GoogleImportSource[] = []
  for (const id of GOOGLE_IMPORT_BROWSERS) {
    const dir = dirOf(id)
    if (!dir || !existsSync(dir)) continue
    let entries: string[] = []
    try {
      entries = readdirSync(dir).filter((e) => /^(Default|Profile \d+)$/.test(e))
    } catch {
      continue
    }
    const profiles = entries
      .filter((p) => {
        try {
          return statSync(join(dir, p)).isDirectory() && LOGIN_FILES.some((f) => existsSync(join(dir, p, f)))
        } catch {
          return false
        }
      })
      .sort((a, b) => (a === 'Default' ? -1 : b === 'Default' ? 1 : a.localeCompare(b, undefined, { numeric: true })))
      .map((p) => ({ id: p, name: p === 'Default' ? 'Default profile' : p }))
    if (profiles.length) out.push({ id, name: GOOGLE_IMPORT_BROWSER_NAMES[id], profiles })
  }
  return out
}

interface LoginRow {
  origin_url: string
  signon_realm: string
  username_value: string
  password_value: Buffer
  blacklisted_by_user: number
}

/** Read a copy of each Login Data file: decrypted logins (memory only) and the browser's "never save" sites. */
export function readBrowserLogins(profileDir: string, key: Buffer): { entries: LoginEntry[]; never: string[]; skipped: number } {
  const entries: LoginEntry[] = []
  const never = new Set<string>()
  let skipped = 0
  for (const f of LOGIN_FILES) {
    const src = join(profileDir, f)
    if (!existsSync(src)) continue
    const tmp = mkdtempSync(join(tmpdir(), 'lumen-logins-'))
    try {
      const copy = join(tmp, 'Login Data')
      copyFileSync(src, copy)
      for (const ext of ['-wal', '-journal']) if (existsSync(src + ext)) copyFileSync(src + ext, copy + ext)
      const db = new BetterSqlite3(copy, { readonly: true, fileMustExist: true })
      try {
        const rows = db.prepare('SELECT origin_url, signon_realm, username_value, password_value, blacklisted_by_user FROM logins').all() as LoginRow[]
        for (const r of rows) {
          if (r.blacklisted_by_user) {
            const o = loginOrigin(r.signon_realm || r.origin_url)
            if (o) never.add(o)
            continue
          }
          const pw = r.password_value ? decryptPasswordValue(Buffer.from(r.password_value), key) : null
          const e = pw === null ? null : cleanEntry({ url: r.signon_realm || r.origin_url, username: r.username_value, password: pw })
          if (e) entries.push(e)
          else skipped++
        }
      } finally {
        db.close()
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  return { entries, never: [...never], skipped }
}

export async function importBrowserPasswords(
  store: PasswordStore,
  o: { browser: GoogleImportBrowser; sourceProfile: string; dir?: string | null; password?: () => Promise<string> },
): Promise<PasswordImportResult> {
  const name = GOOGLE_IMPORT_BROWSER_NAMES[o.browser]
  if (!store.available) return { ok: false, added: 0, updated: 0, skipped: 0, error: 'Secure storage is not available on this Mac.' }
  const dir = o.dir === undefined ? browserUserDataDir(o.browser) : o.dir
  const profileDir = dir ? join(dir, o.sourceProfile) : null
  if (!profileDir || !/^(Default|Profile \d+)$/.test(o.sourceProfile) || !LOGIN_FILES.some((f) => existsSync(join(profileDir, f))))
    return { ok: false, added: 0, updated: 0, skipped: 0, error: `That ${name} profile has no saved passwords.` }
  let secret: string
  try {
    secret = await (o.password ?? (() => readSafeStoragePassword(o.browser)))()
  } catch (e) {
    return { ok: false, added: 0, updated: 0, skipped: 0, error: e instanceof Error ? e.message : `Could not read ${name}'s key.` }
  }
  const key = deriveKey(secret)
  try {
    const read = readBrowserLogins(profileDir, key)
    const r = store.saveAll(read.entries)
    for (const n of read.never) store.setNever(n, true, { silent: true })
    if (!read.entries.length && !read.never.length) return { ok: false, added: 0, updated: 0, skipped: read.skipped, error: `No passwords could be read from ${name}.` }
    return { ok: true, added: r.added, updated: r.updated, skipped: r.skipped + read.skipped, never: read.never.length }
  } catch (e) {
    return { ok: false, added: 0, updated: 0, skipped: 0, error: `Could not read ${name}'s passwords (${e instanceof Error ? e.message : 'unknown error'}).` }
  } finally {
    key.fill(0)
  }
}
