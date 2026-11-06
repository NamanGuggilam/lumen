import { describe, expect, it } from 'vitest'
import { displayDomain, registrableDomain, sameSite } from '../../../src/main/peek/sameSite'

describe('registrableDomain', () => {
  it('handles plain and subdomain hosts', () => {
    expect(registrableDomain('example.com')).toBe('example.com')
    expect(registrableDomain('a.b.example.com')).toBe('example.com')
    expect(registrableDomain('WWW.Example.COM.')).toBe('example.com')
  })
  it('handles co.uk-style suffixes', () => {
    expect(registrableDomain('www.bbc.co.uk')).toBe('bbc.co.uk')
    expect(registrableDomain('shop.example.com.au')).toBe('example.com.au')
    expect(registrableDomain('x.ac.jp')).toBe('x.ac.jp')
  })
  it('handles multi-tenant hosts', () => {
    expect(registrableDomain('alice.github.io')).toBe('alice.github.io')
    expect(registrableDomain('docs.alice.github.io')).toBe('alice.github.io')
    expect(registrableDomain('app.vercel.app')).toBe('app.vercel.app')
  })
  it('leaves ips and single labels alone', () => {
    expect(registrableDomain('127.0.0.1')).toBe('127.0.0.1')
    expect(registrableDomain('localhost')).toBe('localhost')
    expect(registrableDomain('[::1]')).toBe('[::1]')
  })
})

describe('sameSite', () => {
  it('matches across subdomains, ports and schemes', () => {
    expect(sameSite('https://mail.google.com/a', 'https://www.google.com:8443/b')).toBe(true)
    expect(sameSite('http://example.com', 'https://example.com/x')).toBe(true)
  })
  it('separates different sites', () => {
    expect(sameSite('https://example.com', 'https://example.org')).toBe(false)
    expect(sameSite('https://a.co.uk', 'https://b.co.uk')).toBe(false)
    expect(sameSite('https://alice.github.io', 'https://bob.github.io')).toBe(false)
    expect(sameSite('https://notexample.com', 'https://example.com')).toBe(false)
  })
  it('is false for unparsable input', () => {
    expect(sameSite('nope', 'https://example.com')).toBe(false)
  })
})

describe('displayDomain', () => {
  it('strips www', () => {
    expect(displayDomain('https://www.example.com/x')).toBe('example.com')
    expect(displayDomain('garbage')).toBe('')
  })
})
