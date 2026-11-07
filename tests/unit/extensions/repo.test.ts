import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { MIGRATIONS } from '../../../src/main/db/migrations'
import { ExtensionsRepo } from '../../../src/main/extensions/repo'

let db: Db
let repo: ExtensionsRepo
beforeEach(() => {
  db = openDatabase(':memory:')
  repo = new ExtensionsRepo(db.raw)
})
afterEach(() => db.close())

describe('extension_installs (migration 8)', () => {
  it('migration 8 exists with the agreed columns', () => {
    expect(MIGRATIONS.some((m) => m.version === 8)).toBe(true)
    const cols = (db.raw.prepare('PRAGMA table_info(extension_installs)').all() as { name: string }[]).map((c) => c.name)
    expect(cols).toEqual(['profile_id', 'extension_id', 'enabled', 'pinned', 'allow_private', 'installed_at', 'spaces', 'pinned_space_ids']) // 9 added the last two
  })
  it('add keeps flags on re-add; flags round trip; remove', () => {
    repo.add('p1', 'a'.repeat(32), 10)
    expect(repo.get('p1', 'a'.repeat(32))).toEqual({ profileId: 'p1', extensionId: 'a'.repeat(32), enabled: true, pinned: false, allowPrivate: false, installedAt: 10, spaces: 'all', pinnedSpaceIds: [] })
    repo.setPinned('p1', 'a'.repeat(32), true)
    repo.setEnabled('p1', 'a'.repeat(32), false)
    repo.setAllowPrivate('p1', 'a'.repeat(32), true)
    repo.add('p1', 'a'.repeat(32), 99)
    expect(repo.get('p1', 'a'.repeat(32))).toMatchObject({ enabled: false, pinned: true, allowPrivate: true, installedAt: 10 })
    expect(repo.pinnedCount('p1')).toBe(1)
    repo.remove('p1', 'a'.repeat(32))
    expect(repo.get('p1', 'a'.repeat(32))).toBeNull()
  })
  it('per-Space use and per-Space pins round trip (migration 9)', () => {
    expect(MIGRATIONS.some((m) => m.version === 9)).toBe(true)
    const id = 'a'.repeat(32)
    repo.add('p1', id, 1)
    repo.setSpaces('p1', id, ['s1', 's2'])
    repo.setPinnedSpaces('p1', id, ['s2'])
    expect(repo.get('p1', id)).toMatchObject({ spaces: ['s1', 's2'], pinnedSpaceIds: ['s2'] })
    repo.setSpaces('p1', id, 'all')
    expect(repo.get('p1', id)!.spaces).toBe('all')
  })
  it('installs are per profile', () => {
    repo.add('p1', 'a'.repeat(32), 1)
    repo.add('p2', 'a'.repeat(32), 2)
    repo.add('p2', 'b'.repeat(32), 3)
    expect(repo.list('p1')).toHaveLength(1)
    expect(repo.list('p2').map((r) => r.extensionId)).toEqual(['a'.repeat(32), 'b'.repeat(32)])
  })
})
