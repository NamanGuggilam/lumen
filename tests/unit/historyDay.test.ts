import { describe, expect, it } from 'vitest'
import { dayLabel } from '../../src/shared/panels'

describe('dayLabel', () => {
  const now = new Date(2026, 11, 4, 20, 0).getTime()
  it('Today, Yesterday, then the date', () => {
    expect(dayLabel(new Date(2026, 11, 4, 0, 5).getTime(), now)).toBe('Today')
    expect(dayLabel(new Date(2026, 11, 3, 23, 59).getTime(), now)).toBe('Yesterday')
    expect(dayLabel(new Date(2026, 11, 1, 12, 0).getTime(), now)).toMatch(/Dec/)
  })
})
