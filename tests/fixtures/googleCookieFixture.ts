/** Synthetic Chromium browser dir with an encrypted cookie DB (known password). Never touches a real browser. */
import BetterSqlite3 from 'better-sqlite3'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deriveKey, encryptCookieValue } from '../../src/main/importers/googleCookies'

export const FIXTURE_PASSWORD = 'fixture-safe-storage-password'
const EPOCH = 11_644_473_600
export const toChromium = (unixSeconds: number) => Math.round((unixSeconds + EPOCH) * 1e6)

export interface FixtureCookie {
  host_key: string
  name: string
  value: string
  path?: string
  expiresUnix?: number | null // null = session
  secure?: boolean
  httpOnly?: boolean
  samesite?: number
  plain?: boolean // store in the unencrypted `value` column
}

export function writeCookieDb(file: string, cookies: FixtureCookie[], metaVersion: number, password = FIXTURE_PASSWORD): void {
  const key = deriveKey(password)
  const db = new BetterSqlite3(file)
  db.exec(`CREATE TABLE meta (key TEXT NOT NULL UNIQUE PRIMARY KEY, value TEXT);
    CREATE TABLE cookies (host_key TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, encrypted_value BLOB NOT NULL,
      path TEXT NOT NULL, expires_utc INTEGER NOT NULL, is_secure INTEGER NOT NULL, is_httponly INTEGER NOT NULL,
      samesite INTEGER NOT NULL, has_expires INTEGER NOT NULL);`)
  db.prepare("INSERT INTO meta (key, value) VALUES ('version', ?)").run(String(metaVersion))
  const ins = db.prepare('INSERT INTO cookies VALUES (?,?,?,?,?,?,?,?,?,?)')
  for (const c of cookies) {
    const exp = c.expiresUnix === null ? 0 : toChromium(c.expiresUnix ?? Date.now() / 1000 + 86_400)
    ins.run(
      c.host_key,
      c.name,
      c.plain ? c.value : '',
      c.plain ? Buffer.alloc(0) : encryptCookieValue(c.value, key, metaVersion >= 24 ? c.host_key : undefined),
      c.path ?? '/',
      exp,
      c.secure === false ? 0 : 1,
      c.httpOnly ? 1 : 0,
      c.samesite ?? -1,
      exp ? 1 : 0,
    )
  }
  db.close()
}

/** `<root>/Default/Network/Cookies` plus Local State / Preferences; returns the browser dir. */
export function makeBrowserDir(root: string, cookies: FixtureCookie[], opts: { metaVersion?: number; email?: string; profile?: string } = {}): string {
  const profile = opts.profile ?? 'Default'
  const pdir = join(root, profile)
  mkdirSync(join(pdir, 'Network'), { recursive: true })
  writeCookieDb(join(pdir, 'Network', 'Cookies'), cookies, opts.metaVersion ?? 24)
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { [profile]: { name: 'Fixture' } } } }))
  writeFileSync(join(pdir, 'Preferences'), JSON.stringify(opts.email ? { account_info: [{ email: opts.email }] } : {}))
  return root
}
