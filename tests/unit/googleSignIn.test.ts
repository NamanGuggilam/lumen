import { describe, expect, it } from 'vitest'
import { cookieSetDetails, isGoogleSignInEntry, isSignInFinished } from '../../src/shared/googleSignIn'
import { loadSettings } from '../../src/shared/settings'

describe('clean Google sign-in rules', () => {
  it('detects sign-in entry pages only', () => {
    expect(isGoogleSignInEntry('https://accounts.google.com/ServiceLogin?continue=https://mail.google.com')).toBe(true)
    expect(isGoogleSignInEntry('https://accounts.google.com/v3/signin/identifier?flowName=x')).toBe(true)
    expect(isGoogleSignInEntry('https://accounts.google.com/signin/v2/identifier')).toBe(true)
    expect(isGoogleSignInEntry('https://accounts.google.com/AccountChooser')).toBe(true)
    expect(isGoogleSignInEntry('http://accounts.google.com/ServiceLogin')).toBe(false)
    expect(isGoogleSignInEntry('https://accounts.google.com/o/oauth2/v2/auth?client_id=x')).toBe(false)
    expect(isGoogleSignInEntry('https://myaccount.google.com/')).toBe(false)
    expect(isGoogleSignInEntry('https://accounts.google.com.evil.com/ServiceLogin')).toBe(false)
  })
  it('finishes when leaving accounts.* hops', () => {
    expect(isSignInFinished('https://accounts.google.com/v3/signin/challenge/pwd')).toBe(false)
    expect(isSignInFinished('https://accounts.youtube.com/accounts/SetSID?x')).toBe(false)
    expect(isSignInFinished('https://www.google.com/accounts/SetSID?x')).toBe(false)
    expect(isSignInFinished('https://mail.google.com/mail/u/0/')).toBe(true)
    expect(isSignInFinished('about:blank')).toBe(false)
  })
  it('builds cookie set details', () => {
    const host = cookieSetDetails({ name: '__Host-GAPS', value: 'v', domain: 'accounts.google.com', hostOnly: true, path: '/', secure: true, httpOnly: true, sameSite: 'unspecified' })
    expect(host).toMatchObject({ url: 'https://accounts.google.com/', name: '__Host-GAPS', secure: true, httpOnly: true })
    expect(host).not.toHaveProperty('domain')
    expect(host).not.toHaveProperty('sameSite')
    const dom = cookieSetDetails({ name: 'SID', value: 'v', domain: '.google.com', path: '/', secure: true, expirationDate: 99, sameSite: 'no_restriction' })
    expect(dom).toMatchObject({ url: 'https://google.com/', domain: '.google.com', expirationDate: 99, sameSite: 'no_restriction' })
  })
  it('v13 migration moves the old Chrome default to Firefox', () => {
    expect(loadSettings({ version: 12, advanced: { googleSignInMode: 'chrome' } }).advanced.googleSignInMode).toBe('firefox')
    expect(loadSettings({}).advanced.googleSignInMode).toBe('firefox')
  })
})
