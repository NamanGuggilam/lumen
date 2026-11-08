import { describe, expect, it } from 'vitest'
import { cleanEntry, loginOrigin, loginSite, parseCsv, parsePasswordCsv } from '../../src/shared/passwords'

describe('loginOrigin', () => {
  it('keeps scheme, host and port; drops path, query and credentials', () => {
    expect(loginOrigin('https://Accounts.Google.com/signin?x=1')).toBe('https://accounts.google.com')
    expect(loginOrigin('http://localhost:8080/login')).toBe('http://localhost:8080')
    expect(loginOrigin('https://user:pw@example.com/')).toBe('https://example.com')
  })
  it('refuses anything that is not http(s)', () => {
    for (const u of ['android://abc@com.app/', 'chrome://settings', 'file:///x', 'javascript:alert(1)', 'not a url', ''])
      expect(loginOrigin(u)).toBe(null)
  })
  it('site label drops www and marks http', () => {
    expect(loginSite('https://www.github.com')).toBe('github.com')
    expect(loginSite('http://example.com')).toBe('example.com (http)')
  })
})

describe('CSV import', () => {
  it('parses quotes, doubled quotes, commas and newlines inside fields', () => {
    expect(parseCsv('a,"b,c","d""e"\r\n"multi\nline",x,\n')).toEqual([
      ['a', 'b,c', 'd"e'],
      ['multi\nline', 'x', ''],
    ])
  })
  it('reads a Chrome / Vivaldi export', () => {
    const csv = 'name,url,username,password,note\nGitHub,https://github.com/login,me@x.com,"p,w""1",\nbad,android://x,u,p,\nnopw,https://a.com,u,,\n'
    expect(parsePasswordCsv(csv)).toEqual({ entries: [{ origin: 'https://github.com', username: 'me@x.com', password: 'p,w"1' }], skipped: 2 })
  })
  it('reads Bitwarden and 1Password column names', () => {
    expect(parsePasswordCsv('folder,name,login_uri,login_username,login_password\n,,https://b.com,bu,bp\n')?.entries).toEqual([{ origin: 'https://b.com', username: 'bu', password: 'bp' }])
    expect(parsePasswordCsv('Title,Url,Username,Password\nX,https://o.com/,ou,op\n')?.entries).toEqual([{ origin: 'https://o.com', username: 'ou', password: 'op' }])
  })
  it('a file without url / password columns is not a password export', () => {
    expect(parsePasswordCsv('a,b\n1,2\n')).toBe(null)
    expect(parsePasswordCsv('')).toBe(null)
  })
  it('cleanEntry rejects oversized values', () => {
    expect(cleanEntry({ url: 'https://a.com', username: 'u', password: 'x'.repeat(2000) })).toBe(null)
  })
})
