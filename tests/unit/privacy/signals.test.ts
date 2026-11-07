import { describe, expect, it } from 'vitest'
import { withPrivacySignals } from '../../../src/main/privacy/signals'

describe('withPrivacySignals', () => {
  const h = { 'User-Agent': 'UA', Accept: '*/*' }
  it('is a no-op when off', () => {
    expect(withPrivacySignals(h, false)).toBe(h)
  })
  it('adds DNT and Sec-GPC when on, keeping other headers', () => {
    expect(withPrivacySignals(h, true)).toEqual({ ...h, DNT: '1', 'Sec-GPC': '1' })
  })
  it('replaces existing values case-insensitively (no duplicates)', () => {
    const out = withPrivacySignals({ dnt: '0', 'sec-gpc': '0', A: 'b' }, true)
    expect(out).toEqual({ A: 'b', DNT: '1', 'Sec-GPC': '1' })
  })
})
