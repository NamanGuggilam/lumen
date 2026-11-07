import { describe, expect, it } from 'vitest'
import { buildLoadError, certReason, classifyNetError, errorCopy, hostOf, shouldShowError } from '../../src/shared/netError'
import { CertAllowList, eligibleHost } from '../../src/main/net/certAllow'
import { RecoveryLimiter } from '../../src/main/net/rateLimit'

describe('classifyNetError', () => {
  it('ignores ABORTED, blocked-by-client and non-errors', () => {
    expect(classifyNetError(-3)).toBeNull()
    expect(classifyNetError(-20)).toBeNull()
    expect(classifyNetError(0)).toBeNull()
    expect(classifyNetError(NaN)).toBeNull()
  })
  it('maps the common codes', () => {
    expect(classifyNetError(-106)).toBe('offline')
    expect(classifyNetError(-105)).toBe('dns')
    expect(classifyNetError(-137)).toBe('dns')
    expect(classifyNetError(-7)).toBe('timeout')
    expect(classifyNetError(-118)).toBe('timeout')
    expect(classifyNetError(-102)).toBe('refused')
    expect(classifyNetError(-101)).toBe('reset')
    expect(classifyNetError(-100)).toBe('reset')
    expect(classifyNetError(-2)).toBe('other')
  })
  it('treats the ERR_CERT_* range as cert', () => {
    for (const c of [-200, -201, -202, -207, -219, -299]) expect(classifyNetError(c)).toBe('cert')
    expect(classifyNetError(-199)).toBe('other')
  })
})

describe('shouldShowError / buildLoadError', () => {
  it('never shows for subframes', () => {
    expect(shouldShowError(-105, false)).toBe(false)
    expect(buildLoadError(-105, 'https://a.test/', false)).toBeNull()
  })
  it('never shows for ABORTED', () => {
    expect(buildLoadError(-3, 'https://a.test/', true)).toBeNull()
  })
  it('builds the page model with the host and a cert reason', () => {
    expect(buildLoadError(-105, 'http://nonexistent.invalid/x', true)).toMatchObject({ kind: 'dns', host: 'nonexistent.invalid' })
    const c = buildLoadError(-202, 'https://127.0.0.1:8443/', true)!
    expect(c.kind).toBe('cert')
    expect(c.host).toBe('127.0.0.1:8443')
    expect(c.reason).toBe(certReason(-202))
  })
  it('has copy for every kind and tolerates bad urls', () => {
    for (const k of ['offline', 'dns', 'timeout', 'refused', 'reset', 'cert', 'other'] as const) {
      expect(errorCopy(k).title.length).toBeGreaterThan(3)
    }
    expect(hostOf('not a url')).toBe('not a url')
  })
})

describe('CertAllowList', () => {
  const url = 'https://self-signed.test:8443/path'
  it('rejects by default', () => {
    expect(new CertAllowList().isAllowed('s1', url, 'sha256/AAA')).toBe(false)
  })
  it('allows exactly host + fingerprint + scope', () => {
    const l = new CertAllowList()
    expect(l.allow('s1', url, 'sha256/AAA')).toBe(true)
    expect(l.isAllowed('s1', 'https://self-signed.test:8443/other', 'sha256/AAA')).toBe(true)
    expect(l.isAllowed('s1', 'https://SELF-signed.test:8443/', 'sha256/AAA')).toBe(true)
    expect(l.isAllowed('s1', url, 'sha256/BBB')).toBe(false) // different certificate
    expect(l.isAllowed('s1', 'https://self-signed.test:9000/', 'sha256/AAA')).toBe(false) // different port
    expect(l.isAllowed('s1', 'https://other.test:8443/', 'sha256/AAA')).toBe(false) // different host
    expect(l.isAllowed('s1', 'https://sub.self-signed.test:8443/', 'sha256/AAA')).toBe(false) // subdomain
    expect(l.isAllowed('s2', url, 'sha256/AAA')).toBe(false) // different partition
  })
  it('never allows internal, plain http or malformed urls, or an empty fingerprint', () => {
    const l = new CertAllowList()
    expect(l.allow('s1', 'lumen://settings', 'sha256/AAA')).toBe(false)
    expect(l.allow('s1', 'http://a.test/', 'sha256/AAA')).toBe(false)
    expect(l.allow('s1', 'garbage', 'sha256/AAA')).toBe(false)
    expect(l.allow('s1', url, '')).toBe(false)
    expect(l.isAllowed('s1', 'lumen://settings', 'sha256/AAA')).toBe(false)
    expect(eligibleHost('lumen://settings')).toBeNull()
  })
  it('clear forgets everything', () => {
    const l = new CertAllowList()
    l.allow('s1', url, 'sha256/AAA')
    l.clear()
    expect(l.isAllowed('s1', url, 'sha256/AAA')).toBe(false)
  })
})

describe('RecoveryLimiter', () => {
  it('allows max events per window then recovers', () => {
    const l = new RecoveryLimiter(3, 1000)
    expect([0, 10, 20, 30].map((t) => l.tryAcquire(t))).toEqual([true, true, true, false])
    expect(l.tryAcquire(1500)).toBe(true)
  })
})
