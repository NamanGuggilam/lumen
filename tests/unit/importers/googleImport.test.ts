import BetterSqlite3 from 'better-sqlite3'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  chromiumToUnixSeconds,
  decryptCookieValue,
  deriveKey,
  encryptCookieValue,
  googleRows,
  mapSameSite,
  readGoogleCookieRows,
  toSetDetails,
  type CookieRow,
} from '../../../src/main/importers/googleCookies'
import { googleImportSources, importGoogleSignIn, readSafeStoragePassword } from '../../../src/main/importers/googleSignIn'
import { continueUrlOf, isGoogleBlockedUrl, isGoogleSignInHost, keychainErrorMessage, preferredSource } from '../../../src/shared/googleImport'
import { FIXTURE_PASSWORD, makeBrowserDir, toChromium } from '../../fixtures/googleCookieFixture'

const NOW = 1_800_000_000
const key = deriveKey(FIXTURE_PASSWORD)

describe('key derivation + decryption', () => {
  it('PBKDF2-HMAC-SHA1 saltysalt/1003/16 gives a stable 16-byte key', () => {
    expect(key.length).toBe(16)
    expect(deriveKey('peanuts').toString('hex')).toBe('d9a09d499b4e1b7461f28e67972c6dbd') // independently computed PBKDF2-HMAC-SHA1
    expect(deriveKey(FIXTURE_PASSWORD).equals(key)).toBe(true)
    expect(deriveKey('other').equals(key)).toBe(false)
  })
  it('round-trips v10 without a host hash (meta < 24)', () => {
    const enc = encryptCookieValue('s3cret', key)
    expect(enc.subarray(0, 3).toString()).toBe('v10')
    expect(decryptCookieValue(enc, key, '.google.com', 23)).toBe('s3cret')
  })
  it('strips and verifies SHA-256(host_key) (meta >= 24)', () => {
    const enc = encryptCookieValue('tok', key, '.google.com')
    expect(decryptCookieValue(enc, key, '.google.com', 24)).toBe('tok')
    expect(decryptCookieValue(enc, key, '.evil.com', 24)).toBeNull() // hash mismatch
  })
  it('wrong key, bad prefix and garbage return null instead of throwing', () => {
    const enc = encryptCookieValue('tok', key, '.google.com')
    expect(decryptCookieValue(enc, deriveKey('nope'), '.google.com', 24)).toBeNull()
    expect(decryptCookieValue(Buffer.from('v11abcdefghijklmnopqrstuvwxyz'), key, '.google.com', 24)).toBeNull()
    expect(decryptCookieValue(Buffer.alloc(4), key, '.google.com', 24)).toBeNull()
  })
})

describe('mapping', () => {
  it('Chromium time to Unix seconds', () => {
    expect(chromiumToUnixSeconds(toChromium(NOW))).toBeCloseTo(NOW, 3)
    expect(chromiumToUnixSeconds(0)).toBe(0)
  })
  it('samesite -1/0/1/2', () => {
    expect([-1, 0, 1, 2].map(mapSameSite)).toEqual(['unspecified', 'no_restriction', 'lax', 'strict'])
  })
  it('only google.com / youtube.com hosts and their subdomains', () => {
    for (const h of ['google.com', '.google.com', 'accounts.google.com', '.accounts.google.com', 'accounts.youtube.com', '.youtube.com', 'mail.google.com'])
      expect(isGoogleSignInHost(h), h).toBe(true)
    for (const h of ['evilgoogle.com', 'google.com.evil.com', 'example.com', '.github.com', 'notyoutube.com', 'google.org'])
      expect(isGoogleSignInHost(h), h).toBe(false)
    expect(googleRows([{ host_key: '.google.com' }, { host_key: '.github.com' }])).toEqual([{ host_key: '.google.com' }])
  })
})

const row = (o: Partial<CookieRow> & { value?: string; hash?: boolean }): CookieRow => ({
  host_key: '.google.com',
  name: 'SID',
  value: '',
  encrypted_value: encryptCookieValue(o.value ?? 'v', key, o.hash === false ? undefined : (o.host_key ?? '.google.com')),
  path: '/',
  expires_utc: toChromium(NOW + 1000),
  is_secure: 1,
  is_httponly: 1,
  samesite: -1,
  has_expires: 1,
  ...o,
})

describe('toSetDetails', () => {
  it('domain cookie: url from secure+host+path, domain kept, flags and expiry mapped', () => {
    const d = toSetDetails(row({ value: 'abc', samesite: 0, path: '/a' }), key, 24, NOW)!
    expect(d).toMatchObject({ url: 'https://google.com/a', name: 'SID', value: 'abc', domain: '.google.com', path: '/a', secure: true, httpOnly: true, sameSite: 'no_restriction' })
    expect(d.expirationDate).toBeCloseTo(NOW + 1000, 3)
  })
  it('host-only and __Host- cookies omit domain', () => {
    expect(toSetDetails(row({ host_key: 'accounts.google.com' }), key, 24, NOW)!.domain).toBeUndefined()
    expect(toSetDetails(row({ host_key: 'accounts.google.com', name: '__Host-GAPS' }), key, 24, NOW)!.domain).toBeUndefined()
    expect(toSetDetails(row({ name: '__Host-X' }), key, 24, NOW)!.domain).toBeUndefined()
  })
  it('insecure cookie uses http; session cookie has no expirationDate', () => {
    const d = toSetDetails(row({ is_secure: 0, expires_utc: 0, has_expires: 0 }), key, 24, NOW)!
    expect(d.url.startsWith('http://')).toBe(true)
    expect(d.expirationDate).toBeUndefined()
  })
  it('skips expired and undecryptable cookies; uses plain value when encrypted_value is empty', () => {
    expect(toSetDetails(row({ expires_utc: toChromium(NOW - 5) }), key, 24, NOW)).toBeNull()
    expect(toSetDetails(row({}), deriveKey('wrong'), 24, NOW)).toBeNull()
    expect(toSetDetails(row({ value: 'plain', encrypted_value: Buffer.alloc(0) }), key, 24, NOW)!.value).toBe('plain')
  })
})

describe('block page + helpers', () => {
  it('detects Google rejected pages and the continue URL', () => {
    expect(isGoogleBlockedUrl('https://accounts.google.com/v3/signin/rejected?continue=https%3A%2F%2Fmail.google.com%2F')).toBe(true)
    expect(isGoogleBlockedUrl('https://accounts.google.com/signin/rejected')).toBe(true)
    expect(isGoogleBlockedUrl('https://accounts.google.com/v3/signin/identifier')).toBe(false)
    expect(isGoogleBlockedUrl('https://evil.com/v3/signin/rejected')).toBe(false)
    expect(continueUrlOf('https://accounts.google.com/v3/signin/rejected?continue=https%3A%2F%2Fmail.google.com%2Fmail')).toBe('https://mail.google.com/mail')
    expect(continueUrlOf('https://accounts.google.com/v3/signin/rejected?continue=javascript%3Aalert(1)')).toBeNull()
    expect(continueUrlOf('https://accounts.google.com/v3/signin/rejected')).toBeNull()
  })
  it('prefers Vivaldi, then Chrome', () => {
    expect(preferredSource([{ id: 'chrome' }, { id: 'vivaldi' }])).toBe('vivaldi')
    expect(preferredSource([{ id: 'chrome' }])).toBe('chrome')
    expect(preferredSource([])).toBeNull()
  })
  it('keychain errors read clearly', () => {
    expect(keychainErrorMessage('vivaldi', { killed: true })).toMatch(/Timed out/)
    expect(keychainErrorMessage('chrome', { code: 44 })).toMatch(/no saved encryption key/)
    expect(keychainErrorMessage('vivaldi', { code: 128, stderr: 'User canceled the authorization' })).toMatch(/denied/)
  })
  it('the test password override only works under LUMEN_TEST', async () => {
    await expect(readSafeStoragePassword('vivaldi', { LUMEN_TEST: '1', LUMEN_TEST_SAFE_STORAGE_PASSWORD: 'x' })).resolves.toBe('x')
  })
})

describe('reading a cookie DB and importing', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lumen-gimport-'))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const cookies = [
    { host_key: '.google.com', name: 'SID', value: 'sid-value', httpOnly: true, samesite: 0 },
    { host_key: 'accounts.google.com', name: 'LSID', value: 'lsid-value' },
    { host_key: '.youtube.com', name: 'LOGIN_INFO', value: 'yt-value' },
    { host_key: '.github.com', name: 'user_session', value: 'github-secret' },
    { host_key: '.google.com', name: 'OLD', value: 'old', expiresUnix: 1000 },
  ]

  it('copies to temp, filters to Google hosts, deletes the copy', () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies, { email: 'a@b.test' })
    const before = readdirSync(tmpdir()).filter((f) => f.startsWith('lumen-cookies-')).length
    const r = readGoogleCookieRows(join(dir, 'Default', 'Network', 'Cookies'))
    expect(r.metaVersion).toBe(24)
    expect(r.rows.map((x) => x.host_key).sort()).toEqual(['.google.com', '.google.com', '.youtube.com', 'accounts.google.com'])
    expect(readdirSync(tmpdir()).filter((f) => f.startsWith('lumen-cookies-')).length).toBe(before)
  })

  it("scope 'all' keeps every site's cookies (GitHub etc.)", () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies, { email: 'a@b.test' })
    const r = readGoogleCookieRows(join(dir, 'Default', 'Network', 'Cookies'), 'all')
    expect(r.rows.map((x) => x.host_key)).toContain('.github.com')
    expect(r.rows.length).toBe(cookies.length)
  })

  it('imports every site with scope all (GitHub sign-in included)', async () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies, { email: 'a@b.test' })
    const set: Record<string, unknown>[] = []
    const target = { cookies: { set: async (d: Record<string, unknown>) => void set.push(d), flushStore: async () => undefined } }
    const r = await importGoogleSignIn({ browser: 'vivaldi', sourceProfile: 'Default', target: target as never, dir, password: async () => FIXTURE_PASSWORD, now: () => Date.now(), scope: 'all' })
    expect(r.ok).toBe(true)
    expect(set.some((d) => d.name === 'user_session' && String(d.url).includes('github.com'))).toBe(true)
  })

  it('lists sources with profile name and account email', () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies, { email: 'a@b.test' })
    const s = googleImportSources((id) => (id === 'vivaldi' ? dir : null))
    expect(s).toEqual([{ id: 'vivaldi', name: 'Vivaldi', profiles: [{ id: 'Default', name: 'Fixture', email: 'a@b.test' }] }])
  })

  it('imports only Google cookies into the target session, skips expired, never non-Google', async () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies, { email: 'a@b.test' })
    const set: Record<string, unknown>[] = []
    let flushed = false
    const target = { cookies: { set: async (d: Record<string, unknown>) => void set.push(d), flushStore: async () => void (flushed = true) } }
    const r = await importGoogleSignIn({ browser: 'vivaldi', sourceProfile: 'Default', target: target as never, dir, password: async () => FIXTURE_PASSWORD, now: () => Date.now() })
    expect(r).toEqual({ ok: true, imported: 3, email: 'a@b.test' })
    expect(flushed).toBe(true)
    expect(set.map((d) => d.name).sort()).toEqual(['LOGIN_INFO', 'LSID', 'SID'])
    expect(JSON.stringify(set)).not.toContain('github')
    expect(set.find((d) => d.name === 'SID')).toMatchObject({ domain: '.google.com', httpOnly: true, sameSite: 'no_restriction', secure: true })
    expect(set.find((d) => d.name === 'LSID')!.domain).toBeUndefined()
  })

  it('wrong password imports nothing and says so; Keychain failure is reported', async () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies)
    const target = { cookies: { set: async () => {}, flushStore: async () => {} } }
    const bad = await importGoogleSignIn({ browser: 'vivaldi', sourceProfile: 'Default', target: target as never, dir, password: async () => 'wrong' })
    expect(bad.ok).toBe(false)
    expect(bad.error).toMatch(/No Google sign-in found/)
    const denied = await importGoogleSignIn({ browser: 'chrome', sourceProfile: 'Default', target: target as never, dir, password: async () => { throw new Error('Keychain access was denied.') } })
    expect(denied).toEqual({ ok: false, imported: 0, error: 'Keychain access was denied.' })
    const missing = await importGoogleSignIn({ browser: 'chrome', sourceProfile: 'Profile 9', target: target as never, dir, password: async () => 'x' })
    expect(missing.error).toMatch(/not found/)
  })

  it('reads a WAL-mode DB copy (cookies only in the -wal file)', () => {
    const dir = makeBrowserDir(join(root, 'v'), cookies)
    expect(existsSync(join(dir, 'Default', 'Network', 'Cookies'))).toBe(true)
    expect(readGoogleCookieRows(join(dir, 'Default', 'Network', 'Cookies')).rows.length).toBe(4)
  })
})
