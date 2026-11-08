/**
 * Built-in password store. Passwords are encrypted with the OS key store (safeStorage on macOS = Keychain) before
 * they reach SQLite, and decrypted only for a fill, a reveal / copy the owner asked for, or a comparison on save.
 * Nothing here logs a username or password.
 */
import { randomUUID } from 'node:crypto'
import type { Database } from 'better-sqlite3'
import type { LoginEntry, SavedLogin } from '../../shared/passwords'

/** Encrypts passwords at rest. Production: Electron safeStorage. Tests: an in-memory AES key. */
export interface PasswordCipher {
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

interface LoginRow {
  id: string
  origin: string
  username: string
  password: Buffer
  created_at: number
  updated_at: number
  last_used_at: number | null
}

const toSaved = (r: LoginRow): SavedLogin => ({ id: r.id, origin: r.origin, username: r.username, createdAt: r.created_at, updatedAt: r.updated_at, lastUsedAt: r.last_used_at })

export type SaveOutcome = 'added' | 'updated' | 'same'

export class PasswordStore {
  private listeners = new Set<() => void>()
  constructor(
    private readonly db: Database,
    private readonly cipher: PasswordCipher,
    private readonly now: () => number = Date.now,
  ) {}

  get available(): boolean {
    return this.cipher.available()
  }

  onChange(l: () => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  private changed(): void {
    for (const l of this.listeners) l()
  }

  list(): SavedLogin[] {
    return (this.db.prepare('SELECT * FROM logins ORDER BY origin, username').all() as LoginRow[]).map(toSaved)
  }

  forOrigin(origin: string): SavedLogin[] {
    return (this.db.prepare('SELECT * FROM logins WHERE origin = ? ORDER BY last_used_at DESC, updated_at DESC').all(origin) as LoginRow[]).map(toSaved)
  }

  get(id: string): SavedLogin | null {
    const r = this.db.prepare('SELECT * FROM logins WHERE id = ?').get(id) as LoginRow | undefined
    return r ? toSaved(r) : null
  }

  /** Plaintext password for one login (fill, or a reveal the owner confirmed). */
  password(id: string): string | null {
    const r = this.db.prepare('SELECT password FROM logins WHERE id = ?').get(id) as { password: Buffer } | undefined
    if (!r) return null
    try {
      return this.cipher.decrypt(r.password)
    } catch {
      return null
    }
  }

  /** What saving this login would do (no write). */
  preview(e: LoginEntry): SaveOutcome {
    const r = this.db.prepare('SELECT id FROM logins WHERE origin = ? AND username = ?').get(e.origin, e.username) as { id: string } | undefined
    if (!r) return 'added'
    return this.password(r.id) === e.password ? 'same' : 'updated'
  }

  save(e: LoginEntry, opts: { silent?: boolean } = {}): SaveOutcome {
    const outcome = this.preview(e)
    const t = this.now()
    if (outcome === 'added')
      this.db
        .prepare('INSERT INTO logins (id, origin, username, password, created_at, updated_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)')
        .run(randomUUID(), e.origin, e.username, this.cipher.encrypt(e.password), t, t)
    else if (outcome === 'updated')
      this.db.prepare('UPDATE logins SET password = ?, updated_at = ? WHERE origin = ? AND username = ?').run(this.cipher.encrypt(e.password), t, e.origin, e.username)
    if (outcome !== 'same' && !opts.silent) this.changed()
    return outcome
  }

  /** Many at once (import), one transaction. */
  saveAll(entries: LoginEntry[]): { added: number; updated: number; skipped: number } {
    const out = { added: 0, updated: 0, skipped: 0 }
    this.db.transaction(() => {
      for (const e of entries) {
        const o = this.save(e, { silent: true })
        if (o === 'added') out.added++
        else if (o === 'updated') out.updated++
        else out.skipped++
      }
    })()
    if (out.added || out.updated) this.changed()
    return out
  }

  update(id: string, patch: { username?: string; password?: string }): boolean {
    const cur = this.get(id)
    if (!cur) return false
    const t = this.now()
    try {
      if (patch.username !== undefined) this.db.prepare('UPDATE logins SET username = ?, updated_at = ? WHERE id = ?').run(patch.username, t, id)
      if (patch.password !== undefined) this.db.prepare('UPDATE logins SET password = ?, updated_at = ? WHERE id = ?').run(this.cipher.encrypt(patch.password), t, id)
    } catch {
      return false // UNIQUE(origin, username): that username already exists for the site
    }
    this.changed()
    return true
  }

  markUsed(id: string): void {
    this.db.prepare('UPDATE logins SET last_used_at = ? WHERE id = ?').run(this.now(), id)
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM logins WHERE id = ?').run(id)
    this.changed()
  }

  // ── sites you said "Never" to ──
  isNever(origin: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM login_never WHERE origin = ?').get(origin)
  }
  neverList(): string[] {
    return (this.db.prepare('SELECT origin FROM login_never ORDER BY origin').all() as { origin: string }[]).map((r) => r.origin)
  }
  setNever(origin: string, on: boolean, opts: { silent?: boolean } = {}): void {
    if (on) this.db.prepare('INSERT OR IGNORE INTO login_never (origin, created_at) VALUES (?, ?)').run(origin, this.now())
    else this.db.prepare('DELETE FROM login_never WHERE origin = ?').run(origin)
    if (!opts.silent) this.changed()
  }
}
