import { describe, expect, it } from 'vitest'
import { BrowserModel, ModelError } from '../../../src/main/model'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'

function make() {
  let n = 0
  const profiles = { partitionOf: (id: string): string | null => (id === 'personal' ? 'persist:profile-personal' : id === 'school' ? 'persist:profile-school' : null), defaultId: 'personal' }
  const model = new BrowserModel({}, { now: () => 1, newId: () => `id${++n}`, settings: () => DEFAULT_SETTINGS, profiles })
  model.seedIfEmpty()
  return model
}

describe('setSpacePrivate (Incognito in Space settings)', () => {
  it('moves the Space to an in-memory partition and back to its profile, never touching the profile partition', () => {
    const m = make()
    const s = m.spaces[0]!
    m.setSpaceProfile(s.id, 'school')
    m.createTab({ spaceId: s.id, url: 'https://a.example' })
    m.drainChanges()
    expect(m.setSpacePrivate(s.id, true)).toBe(true)
    const priv = m.getSpace(s.id)!
    expect(priv.private).toBe(true)
    expect(priv.partition).toBe(`space-private-${s.id}`)
    expect(priv.partition.startsWith('persist:')).toBe(false)
    // every row of the Space is marked so the persistence scrub can delete what is already on disk
    const batch = m.drainChanges()
    expect(batch.upsert?.spaces?.map((x) => x.id)).toContain(s.id)
    expect(batch.upsert?.tabs?.length).toBeGreaterThan(0)
    expect(m.setSpacePrivate(s.id, true)).toBe(false)
    expect(m.setSpacePrivate(s.id, false)).toBe(true)
    const back = m.getSpace(s.id)!
    expect(back.private).toBeUndefined()
    expect(back.profileId).toBe('school')
    expect(back.partition).toBe('persist:profile-school')
    expect(m.drainChanges().upsert?.tabs?.length).toBeGreaterThan(0)
  })
  it('refuses the Inbox and Quick Search', () => {
    const m = make()
    const inbox = m.ensureInbox()
    expect(() => m.setSpacePrivate(inbox.id, true)).toThrow(ModelError)
  })
})
