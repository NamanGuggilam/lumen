/**
 * The real ProfileRegistry: profiles live in SQLite (`profiles` table). A profile's partition never changes.
 * Pure of Electron; erasing a deleted profile's data is the caller's job (it owns sessions).
 */
import type { Database } from 'better-sqlite3'
import { FRESH_PERSONAL_PARTITION, PERSONAL_COLOR, PERSONAL_PROFILE_ID, PROFILE_COLORS, PROFILE_NAME_MAX, type Profile } from '../../shared/profiles'
import { ModelError } from '../model/errors'
import type { ProfileRegistry } from './registry'

const HEX = /^#[0-9a-fA-F]{6}$/

interface Row {
  id: string
  name: string
  partition: string
  color: string
  created_at: number
}
const toProfile = (r: Row): Profile => ({ id: r.id, name: r.name, partition: r.partition, color: r.color, createdAt: r.created_at })

export interface ProfileStoreDeps {
  newId: () => string
  now: () => number
  /** Number of Spaces using the profile (deletion is refused while > 0). */
  usage: (profileId: string) => number
}

export class ProfileStore implements ProfileRegistry {
  private listeners = new Set<() => void>()
  constructor(private readonly db: Database, private readonly deps: ProfileStoreDeps) {
    this.ensurePersonal()
  }

  /** A fresh install (or a lost row) still has a Personal profile. */
  private ensurePersonal(): void {
    if (this.get(PERSONAL_PROFILE_ID)) return
    this.db
      .prepare('INSERT OR IGNORE INTO profiles (id, name, partition, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(PERSONAL_PROFILE_ID, 'Personal', FRESH_PERSONAL_PARTITION, PERSONAL_COLOR, this.deps.now())
  }

  list(): Profile[] {
    const rows = this.db.prepare('SELECT * FROM profiles ORDER BY (id = ?) DESC, created_at, name').all(PERSONAL_PROFILE_ID) as Row[]
    return rows.map(toProfile)
  }
  get(id: string): Profile | null {
    const r = this.db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Row | undefined
    return r ? toProfile(r) : null
  }
  byPartition(partition: string): Profile | null {
    const r = this.db.prepare('SELECT * FROM profiles WHERE partition = ?').get(partition) as Row | undefined
    return r ? toProfile(r) : null
  }
  panelsPartition(): string {
    return (this.get(PERSONAL_PROFILE_ID) ?? { partition: FRESH_PERSONAL_PARTITION }).partition
  }
  partitionOf(id: string): string | null {
    return this.get(id)?.partition ?? null
  }
  onChange(l: () => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  private emit(): void {
    for (const l of [...this.listeners]) l()
  }

  private cleanName(name: string): string {
    const n = name.trim()
    if (!n) throw new ModelError('invalid_argument', 'Profile name is empty')
    if (n.length > PROFILE_NAME_MAX) throw new ModelError('invalid_argument', 'Profile name is too long')
    return n
  }
  private cleanColor(c: string): string {
    if (!HEX.test(c)) throw new ModelError('invalid_argument', `Invalid color: ${c}`)
    return c.toLowerCase()
  }

  create(input: { name: string; color?: string }): Profile {
    const id = this.deps.newId()
    const color = this.cleanColor(input.color ?? PROFILE_COLORS[this.list().length % PROFILE_COLORS.length]!)
    this.db
      .prepare('INSERT INTO profiles (id, name, partition, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, this.cleanName(input.name), `persist:profile-${id}`, color, this.deps.now())
    this.emit()
    return this.get(id)!
  }

  update(id: string, patch: { name?: string; color?: string }): Profile {
    const p = this.get(id)
    if (!p) throw new ModelError('invalid_argument', `No profile ${id}`)
    const name = patch.name !== undefined ? this.cleanName(patch.name) : p.name
    const color = patch.color !== undefined ? this.cleanColor(patch.color) : p.color
    this.db.prepare('UPDATE profiles SET name = ?, color = ? WHERE id = ?').run(name, color, id)
    this.emit()
    return this.get(id)!
  }

  /** Removes the row only when no Space uses it; returns the profile so the caller can erase its data. Personal stays. */
  remove(id: string): Profile {
    const p = this.get(id)
    if (!p) throw new ModelError('invalid_argument', `No profile ${id}`)
    if (id === PERSONAL_PROFILE_ID) throw new ModelError('invalid_argument', 'Personal cannot be deleted')
    if (this.deps.usage(id) > 0) throw new ModelError('invalid_argument', 'A Space still uses this profile')
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id)
    this.emit()
    return p
  }
}
