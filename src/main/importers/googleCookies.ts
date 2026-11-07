/**
 * Decrypt and map Chromium (macOS) cookies for the Google sign-in import. Pure functions + one DB reader.
 * No Electron imports. Decrypted keys and values live in memory only and are never logged.
 */
import BetterSqlite3 from 'better-sqlite3'
import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync, timingSafeEqual } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isGoogleSignInHost } from '../../shared/googleImport'

const SALT = 'saltysalt'
const ITERATIONS = 1003
const KEY_LEN = 16
const IV = Buffer.alloc(16, 0x20) // 16 spaces
const V10 = Buffer.from('v10')
/** From this DB meta version, the plaintext is prefixed with SHA-256(host_key). */
export const HOST_HASH_META_VERSION = 24
const CHROMIUM_EPOCH_SECONDS = 11_644_473_600

/** PBKDF2-HMAC-SHA1(password, 'saltysalt', 1003, 16): the macOS Chromium cookie key. */
export function deriveKey(password: string): Buffer {
  return pbkdf2Sync(password, SALT, ITERATIONS, KEY_LEN, 'sha1')
}

/** Encrypt like Chromium does (used by tests to build synthetic fixtures). */
export function encryptCookieValue(value: string, key: Buffer, hostKey?: string): Buffer {
  const prefix = hostKey === undefined ? Buffer.alloc(0) : createHash('sha256').update(hostKey).digest()
  const c = createCipheriv('aes-128-cbc', key, IV)
  return Buffer.concat([V10, c.update(Buffer.concat([prefix, Buffer.from(value, 'utf8')])), c.final()])
}

/**
 * Decrypt one cookie value. `hostKey` + `metaVersion` drive the SHA-256(host_key) prefix check (meta >= 24).
 * Returns null when it cannot be decrypted or the host hash does not match (never throws).
 */
export function decryptCookieValue(encrypted: Buffer, key: Buffer, hostKey: string, metaVersion: number): string | null {
  if (encrypted.length < V10.length + 16 || !encrypted.subarray(0, 3).equals(V10)) return null
  let plain: Buffer
  try {
    const d = createDecipheriv('aes-128-cbc', key, IV)
    plain = Buffer.concat([d.update(encrypted.subarray(3)), d.final()])
  } catch {
    return null
  }
  if (metaVersion >= HOST_HASH_META_VERSION) {
    if (plain.length < 32) return null
    const expected = createHash('sha256').update(hostKey).digest()
    if (!timingSafeEqual(plain.subarray(0, 32), expected)) return null
    plain = plain.subarray(32)
  }
  return plain.toString('utf8')
}

/** Chromium time (microseconds since 1601) to Unix seconds. 0 means "no expiry" (session cookie). */
export function chromiumToUnixSeconds(us: number): number {
  if (!Number.isFinite(us) || us <= 0) return 0
  return us / 1e6 - CHROMIUM_EPOCH_SECONDS
}

export type ElectronSameSite = 'unspecified' | 'no_restriction' | 'lax' | 'strict'
/** Chromium samesite column: -1 unspecified, 0 none, 1 lax, 2 strict. */
export function mapSameSite(v: number): ElectronSameSite {
  return v === 0 ? 'no_restriction' : v === 1 ? 'lax' : v === 2 ? 'strict' : 'unspecified'
}

export interface CookieRow {
  host_key: string
  name: string
  value: string
  encrypted_value: Buffer
  path: string
  expires_utc: number
  is_secure: number
  is_httponly: number
  samesite: number
  has_expires?: number
}

export interface CookieSetDetails {
  url: string
  name: string
  value: string
  domain?: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: ElectronSameSite
  expirationDate?: number
}

/** Rows we import: Google sign-in hosts only. */
export const googleRows = <T extends { host_key: string }>(rows: T[]): T[] => rows.filter((r) => isGoogleSignInHost(r.host_key))

/** Cookie row -> session.cookies.set details, or null if expired / undecryptable. Host-only and __Host- cookies omit `domain`. */
export function toSetDetails(row: CookieRow, key: Buffer, metaVersion: number, nowSeconds: number): CookieSetDetails | null {
  const expires = chromiumToUnixSeconds(row.expires_utc)
  const persistent = row.has_expires === undefined ? row.expires_utc > 0 : row.has_expires === 1 && row.expires_utc > 0
  if (persistent && expires <= nowSeconds) return null
  let value = row.value
  if (row.encrypted_value && row.encrypted_value.length > 0) {
    const v = decryptCookieValue(row.encrypted_value, key, row.host_key, metaVersion)
    if (v === null) return null
    value = v
  }
  const secure = row.is_secure === 1
  const host = row.host_key.replace(/^\./, '')
  const hostOnly = !row.host_key.startsWith('.') || row.name.startsWith('__Host-')
  return {
    url: `${secure ? 'https' : 'http'}://${host}${row.path || '/'}`,
    name: row.name,
    value,
    ...(hostOnly ? {} : { domain: row.host_key }),
    path: row.path || '/',
    secure,
    httpOnly: row.is_httponly === 1,
    sameSite: mapSameSite(row.samesite),
    ...(persistent ? { expirationDate: expires } : {}),
  }
}

export interface ReadCookies {
  rows: CookieRow[]
  metaVersion: number
}

/** Where a profile keeps its cookie DB: Network/Cookies (Chromium 96+), else the legacy Cookies. */
export function cookieDbPath(profileDir: string): string | null {
  for (const rel of [join('Network', 'Cookies'), 'Cookies']) {
    const p = join(profileDir, rel)
    if (existsSync(p)) return p
  }
  return null
}

/**
 * Read the Google cookie rows from a (possibly locked, in-use) cookie DB: copy it (+ -wal/-journal) to a
 * temp dir, open the copy read-only, query, and delete the copy.
 */
export function readGoogleCookieRows(dbPath: string, scope: 'google' | 'all' = 'google'): ReadCookies {
  const dir = mkdtempSync(join(tmpdir(), 'lumen-cookies-'))
  try {
    const copy = join(dir, 'Cookies')
    copyFileSync(dbPath, copy)
    for (const ext of ['-wal', '-journal']) if (existsSync(dbPath + ext)) copyFileSync(dbPath + ext, copy + ext)
    const db = new BetterSqlite3(copy, { readonly: true, fileMustExist: true })
    try {
      let metaVersion = 0
      try {
        const m = db.prepare("SELECT value FROM meta WHERE key = 'version'").get() as { value?: string | number } | undefined
        metaVersion = Number(m?.value) || 0
      } catch {
        /* no meta table: oldest format */
      }
      const rows = db
        .prepare('SELECT host_key, name, value, encrypted_value, path, expires_utc, is_secure, is_httponly, samesite, has_expires FROM cookies')
        .all() as CookieRow[]
      return { rows: scope === 'all' ? rows : googleRows(rows), metaVersion }
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
