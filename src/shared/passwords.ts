/**
 * Built-in passwords: pure helpers (origin matching, CSV import parsing). No Electron, no storage.
 * Passwords themselves never appear in the UI types below: `SavedLogin` carries only origin + username.
 */
import { PW_MAX_PASSWORD, PW_MAX_USERNAME } from './passwordChannels'

export interface SavedLogin {
  id: string
  /** scheme://host[:port], e.g. "https://accounts.google.com". */
  origin: string
  username: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

/** What the overlay card shows: accounts to pick (usernames only), or "Save password?" for one username. */
export type AutofillCard =
  | { mode: 'fill'; site: string; accounts: { id: string; username: string }[] }
  | { mode: 'save'; site: string; username: string; update: boolean }

/** Settings → Passwords listing. */
export interface PasswordsListing {
  available: boolean
  logins: SavedLogin[]
  never: string[]
}

/** One login to import or save (in memory only). */
export interface LoginEntry {
  origin: string
  username: string
  password: string
}

export interface PasswordImportResult {
  ok: boolean
  added: number
  updated: number
  skipped: number
  /** "Never save" sites carried over from the source browser. */
  never?: number
  error?: string
  /** CSV import: the file was moved to the Trash afterwards. */
  trashed?: boolean
}

/** The origin a login belongs to: http(s) only, scheme + host (+ port). Anything else is null. */
export function loginOrigin(url: string): string | null {
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (!u.hostname) return null
  return `${u.protocol}//${u.host}`.toLowerCase()
}

/** Shown in lists: the host without "www.". */
export function loginSite(origin: string): string {
  try {
    const u = new URL(origin)
    return (u.port ? u.host : u.hostname).replace(/^www\./, '') + (u.protocol === 'http:' ? ' (http)' : '')
  } catch {
    return origin
  }
}

/** A usable entry (http(s) origin, sane lengths, a password). */
export function cleanEntry(e: { url?: string; origin?: string; username?: string; password?: string }): LoginEntry | null {
  const origin = loginOrigin(e.origin ?? e.url ?? '')
  const username = (e.username ?? '').trim()
  const password = e.password ?? ''
  if (!origin || !password || password.length > PW_MAX_PASSWORD || username.length > PW_MAX_USERNAME) return null
  return { origin, username, password }
}

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''))
}

/** Column names each password manager / browser uses in its CSV export. */
const COLUMNS = {
  url: ['url', 'login_uri', 'website', 'web site', 'origin', 'login url'],
  username: ['username', 'login_username', 'login', 'user name', 'email', 'user'],
  password: ['password', 'login_password'],
}

/**
 * Logins from a password CSV export (Chrome / Vivaldi / Edge / Brave, Safari, Bitwarden, 1Password, Firefox).
 * Returns null when the header has no URL or password column.
 */
export function parsePasswordCsv(text: string): { entries: LoginEntry[]; skipped: number } | null {
  const rows = parseCsv(text)
  const header = rows[0]?.map((h) => h.trim().toLowerCase())
  if (!header) return null
  const col = (names: string[]) => header.findIndex((h) => names.includes(h))
  const iu = col(COLUMNS.url)
  const iun = col(COLUMNS.username)
  const ip = col(COLUMNS.password)
  if (iu < 0 || ip < 0) return null
  const entries: LoginEntry[] = []
  let skipped = 0
  for (const r of rows.slice(1)) {
    const e = cleanEntry({ url: r[iu], username: iun >= 0 ? r[iun] : '', password: r[ip] })
    if (e) entries.push(e)
    else skipped++
  }
  return { entries, skipped }
}
