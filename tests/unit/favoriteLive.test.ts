import { describe, expect, it } from 'vitest'
import { badgeText, favoriteLabel, unreadFromTitle } from '../../src/shared/favorites'

describe('unreadFromTitle', () => {
  it('reads a count at the start of the title', () => {
    expect(unreadFromTitle('(3) Inbox')).toBe(3)
    expect(unreadFromTitle('(12) WhatsApp')).toBe(12)
    expect(unreadFromTitle('[5] Slack | general')).toBe(5)
    expect(unreadFromTitle('(99+) LinkedIn')).toBe(99)
    expect(unreadFromTitle('  (1) YouTube')).toBe(1)
  })
  it("reads Gmail's count after the folder name", () => {
    expect(unreadFromTitle('Inbox (12) - you@example.com - Gmail')).toBe(12)
    expect(unreadFromTitle('Inbox (1) | Mail')).toBe(1)
  })
  it('is null when there is no count, or the number is not one', () => {
    expect(unreadFromTitle('Inbox - you@example.com - Gmail')).toBeNull()
    expect(unreadFromTitle('(0) Inbox')).toBeNull()
    expect(unreadFromTitle('Kerr metric (2021) - Journal of Physics')).toBeNull() // a year
    expect(unreadFromTitle('f(x) (3) - notes on functions')).toBeNull() // brackets before it
    expect(unreadFromTitle('(3)')).toBeNull() // nothing after it
    expect(unreadFromTitle('(abc) Title')).toBeNull()
    expect(unreadFromTitle('')).toBeNull()
    expect(unreadFromTitle(undefined)).toBeNull()
  })
})

describe('badgeText / favoriteLabel', () => {
  it('caps the badge at 99+', () => {
    expect(badgeText(7)).toBe('7')
    expect(badgeText(99)).toBe('99')
    expect(badgeText(128)).toBe('99+')
  })
  it('the tooltip says what the tile shows', () => {
    const base = { title: 'Music', url: 'https://music.example/', away: false }
    expect(favoriteLabel(base)).toBe('Music')
    expect(favoriteLabel({ ...base, badge: 3 })).toBe('Music · 3 unread')
    expect(favoriteLabel({ ...base, media: { title: 'Clair de Lune', artist: 'Debussy', playing: true } })).toBe('Music · Playing: Clair de Lune · Debussy')
    expect(favoriteLabel({ ...base, away: true, media: { title: 'Show', playing: false } })).toBe('Music (away from music.example) · Paused: Show')
  })
})
