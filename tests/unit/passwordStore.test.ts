import BetterSqlite3 from 'better-sqlite3'
import { createCipheriv } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db'
import { decryptPasswordValue, importBrowserPasswords, passwordImportSources, readBrowserLogins } from '../../src/main/importers/browserPasswords'
import { deriveKey } from '../../src/main/importers/googleCookies'
import { memoryCipher } from '../../src/main/passwords/cipher'
import { PasswordStore } from '../../src/main/passwords/store'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const store = () => {
  const db = openDatabase(':memory:')
  let t = 1000
  return { db, s: new PasswordStore(db.raw, memoryCipher(), () => ++t) }
}

describe('PasswordStore', () => {
  it('stores ciphertext only, decrypts on request, and reports added / same / updated', () => {
    const { db, s } = store()
    expect(s.save({ origin: 'https://a.com', username: 'me', password: 'hunter2' })).toBe('added')
    const raw = db.raw.prepare('SELECT password FROM logins').get() as { password: Buffer }
    expect(raw.password.includes(Buffer.from('hunter2'))).toBe(false)
    expect(s.save({ origin: 'https://a.com', username: 'me', password: 'hunter2' })).toBe('same')
    expect(s.save({ origin: 'https://a.com', username: 'me', password: 'new' })).toBe('updated')
    const [l] = s.forOrigin('https://a.com')
    expect(l).toMatchObject({ origin: 'https://a.com', username: 'me' })
    expect(Object.keys(l!)).not.toContain('password')
    expect(s.password(l!.id)).toBe('new')
    expect(s.forOrigin('https://evil-a.com')).toEqual([])
  })
  it('saveAll counts; never list; remove; rename conflict refused', () => {
    const { s } = store()
    expect(s.saveAll([{ origin: 'https://a.com', username: 'x', password: '1' }, { origin: 'https://a.com', username: 'y', password: '2' }, { origin: 'https://a.com', username: 'x', password: '1' }])).toEqual({ added: 2, updated: 0, skipped: 1 })
    const [x, y] = s.forOrigin('https://a.com').sort((p, q) => p.username.localeCompare(q.username))
    expect(s.update(y!.id, { username: 'x' })).toBe(false)
    s.remove(x!.id)
    expect(s.list().map((l) => l.username)).toEqual(['y'])
    s.setNever('https://b.com', true)
    expect(s.isNever('https://b.com')).toBe(true)
    expect(s.neverList()).toEqual(['https://b.com'])
  })
})

describe('Vivaldi / Chrome import', () => {
  const enc = (v: string, key: Buffer) => {
    const c = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
    return Buffer.concat([Buffer.from('v10'), c.update(v, 'utf8'), c.final()])
  }
  const fixture = (secret: string) => {
    const root = mkdtempSync(join(tmpdir(), 'lumen-pwfix-'))
    dirs.push(root)
    const prof = join(root, 'Default')
    mkdirSync(prof)
    const db = new BetterSqlite3(join(prof, 'Login Data'))
    db.exec('CREATE TABLE logins (origin_url TEXT, signon_realm TEXT, username_value TEXT, password_value BLOB, blacklisted_by_user INTEGER)')
    const key = deriveKey(secret)
    const ins = db.prepare('INSERT INTO logins VALUES (?, ?, ?, ?, ?)')
    ins.run('https://github.com/login', 'https://github.com/', 'me', enc('gh-pw', key), 0)
    ins.run('android://hash@com.app/', 'android://hash@com.app/', 'me', enc('app', key), 0)
    ins.run('https://bank.com/', 'https://bank.com/', '', Buffer.alloc(0), 1)
    ins.run('https://broken.com/', 'https://broken.com/', 'u', Buffer.from('v10garbagegarbagegarbage'), 0)
    db.close()
    return { root, prof, key }
  }
  it('decrypts v10 values and refuses others', () => {
    const key = deriveKey('k')
    expect(decryptPasswordValue(enc('x', key), key)).toBe('x')
    expect(decryptPasswordValue(Buffer.from('v11abc'), key)).toBe(null)
  })
  it('reads logins from a copy, keeps never-save sites, and deletes the copy', () => {
    const { prof, key } = fixture('secret')
    const before = readdirSync(tmpdir()).filter((d) => d.startsWith('lumen-logins-')).length
    const r = readBrowserLogins(prof, key)
    expect(r.entries).toEqual([{ origin: 'https://github.com', username: 'me', password: 'gh-pw' }])
    expect(r.never).toEqual(['https://bank.com'])
    expect(r.skipped).toBe(2)
    expect(readdirSync(tmpdir()).filter((d) => d.startsWith('lumen-logins-')).length).toBe(before)
  })
  it('imports into the store; lists sources with saved logins', async () => {
    const { root } = fixture('secret')
    const { s } = store()
    expect(passwordImportSources((id) => (id === 'vivaldi' ? root : null))).toEqual([{ id: 'vivaldi', name: 'Vivaldi', profiles: [{ id: 'Default', name: 'Default profile' }] }])
    const r = await importBrowserPasswords(s, { browser: 'vivaldi', sourceProfile: 'Default', dir: root, password: async () => 'secret' })
    expect(r).toMatchObject({ ok: true, added: 1, never: 1 })
    expect(s.password(s.forOrigin('https://github.com')[0]!.id)).toBe('gh-pw')
    expect(s.isNever('https://bank.com')).toBe(true)
    const bad = await importBrowserPasswords(s, { browser: 'vivaldi', sourceProfile: '../x', dir: root, password: async () => 'secret' })
    expect(bad.ok).toBe(false)
  })
})
