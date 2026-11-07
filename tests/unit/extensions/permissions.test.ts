import { describe, expect, it } from 'vitest'
import { describePermissions, hasProxyPermission, normalizeBadgeColor, pickIconPath, resolveMessage } from '../../../src/shared/extensionPermissions'

describe('describePermissions', () => {
  it('all-sites access comes first, in plain words', () => {
    const lines = describePermissions({ permissions: ['storage', 'tabs'], host_permissions: ['<all_urls>'] })
    expect(lines[0]).toBe('Read and change all your data on all websites')
    expect(lines).toContain('See the addresses and titles of the pages you visit')
    expect(lines.some((l) => /storage/i.test(l))).toBe(false)
  })
  it('content-script matches count as site access', () => {
    expect(describePermissions({ content_scripts: [{ matches: ['https://*.example.com/*'] }] })).toEqual(['Read and change your data on example.com'])
    expect(describePermissions({ content_scripts: [{ matches: ['*://*/*'] }] })).toEqual(['Read and change all your data on all websites'])
  })
  it('lists a few specific sites and counts the rest', () => {
    const lines = describePermissions({ host_permissions: ['https://a.com/*', 'https://b.com/*', 'https://c.com/*', 'https://d.com/*', 'https://e.com/*'] })
    expect(lines).toEqual(['Read and change your data on a.com, b.com, c.com and 2 more sites'])
  })
  it('maps native messaging, history, bookmarks, downloads', () => {
    const lines = describePermissions({ permissions: ['nativeMessaging', 'history', 'bookmarks', 'downloads'] })
    expect(lines).toContain('Talk to apps on this Mac')
    expect(lines).toContain('Read your browsing history')
    expect(lines).toContain('Read and change your bookmarks')
    expect(lines).toContain('Manage your downloads')
    expect(describePermissions({ permissions: ['nativeMessaging'] }, { computer: 'this computer' })).toEqual(['Talk to apps on this computer'])
  })
  it('does not repeat a line for aliases and ignores harmless permissions', () => {
    expect(describePermissions({ permissions: ['webRequest', 'webRequestBlocking', 'alarms', 'storage', 'unlimitedStorage'] })).toEqual(['See and change the requests pages make'])
  })
  it('mentions optional permissions once', () => {
    expect(describePermissions({ optional_permissions: ['history'], optional_host_permissions: ['*://*/*'] })).toEqual(['May ask for more access later'])
  })
  it('an extension with nothing scary has no lines', () => {
    expect(describePermissions({ permissions: ['storage'] })).toEqual([])
  })
})

describe('proxy detection', () => {
  it('flags proxy in permissions or optional_permissions only', () => {
    expect(hasProxyPermission({ permissions: ['proxy'] })).toBe(true)
    expect(hasProxyPermission({ optional_permissions: ['storage', 'proxy'] })).toBe(true)
    expect(hasProxyPermission({ permissions: ['storage'], host_permissions: ['*://proxy/*'] })).toBe(false)
    expect(hasProxyPermission({})).toBe(false)
  })
})

describe('manifest helpers', () => {
  it('resolves __MSG_ names, case-insensitively, else leaves text alone', () => {
    const messages = { appName: { message: 'Dark Reader' } }
    expect(resolveMessage('__MSG_appname__', messages)).toBe('Dark Reader')
    expect(resolveMessage('Plain', messages)).toBe('Plain')
    expect(resolveMessage('__MSG_missing__', messages)).toBe('__MSG_missing__')
    expect(resolveMessage('__MSG_appName__', null)).toBe('__MSG_appName__')
  })
  it('picks the largest icon not above the target, else the smallest', () => {
    expect(pickIconPath({ 16: 'a.png', 48: 'b.png', 128: 'c.png' }, 48)).toBe('b.png')
    expect(pickIconPath({ 16: 'a.png', 128: 'c.png' }, 48)).toBe('a.png')
    expect(pickIconPath({ 64: 'x.png', 128: 'c.png' }, 48)).toBe('x.png')
    expect(pickIconPath('one.png')).toBe('one.png')
    expect(pickIconPath(undefined)).toBeNull()
  })
  it('normalizes badge colours', () => {
    expect(normalizeBadgeColor('#ff0000')).toBe('#ff0000')
    expect(normalizeBadgeColor([255, 0, 0, 255])).toBe('rgba(255, 0, 0, 1)')
    expect(normalizeBadgeColor([0, 0, 0])).toBe('rgba(0, 0, 0, 1)')
    expect(normalizeBadgeColor(undefined)).toBeNull()
  })
})
