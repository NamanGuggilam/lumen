import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PROXY_BLOCKED_MESSAGE } from '../../../src/shared/extensions'
import { MV2_BLOCKED_MESSAGE, blockedReasonFor, canLoadInto, newestVersionDir, profileDirName, withRetry } from '../../../src/main/extensions/policy'
import { isUntrustedUiSender } from '../../../src/main/uiSenderGate'

const INTERNAL = 'persist:lumen-internal'

describe('where extensions may load', () => {
  const profiles = ['persist:panels', 'persist:space-a']
  it('only persistent profile partitions', () => {
    expect(canLoadInto('persist:space-a', profiles, INTERNAL)).toBe(true)
    expect(canLoadInto('persist:panels', profiles, INTERNAL)).toBe(true)
  })
  it('never the default session, Lumen internal, private or unknown partitions', () => {
    expect(canLoadInto(undefined, profiles, INTERNAL)).toBe(false)
    expect(canLoadInto('', profiles, INTERNAL)).toBe(false)
    expect(canLoadInto(INTERNAL, [...profiles, INTERNAL], INTERNAL)).toBe(false)
    expect(canLoadInto('private-space-x', ['private-space-x'], INTERNAL)).toBe(false)
    expect(canLoadInto('persist:space-zzz', profiles, INTERNAL)).toBe(false)
  })
  it('loadExtension has exactly one call site in src/main (ExtensionsService.loadInto)', () => {
    const hits: string[] = []
    const walk = (dir: string): void => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(n)) {
          const src = readFileSync(p, 'utf8')
          for (const m of src.matchAll(/\.loadExtension\(/g)) hits.push(`${p}:${m.index}`)
        }
      }
    }
    walk(join(process.cwd(), 'src'))
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain(join('extensions', 'service.ts'))
  })
  it('chrome.debugger is never implemented anywhere in src', () => {
    const hits: string[] = []
    const walk = (dir: string): void => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(n) && /chrome\.debugger|'debugger\./.test(readFileSync(p, 'utf8'))) hits.push(p)
      }
    }
    walk(join(process.cwd(), 'src/main/extensions'))
    expect(hits).toEqual([])
  })
})

describe('refusals', () => {
  it('proxy (required or optional) is refused with the owner message', () => {
    expect(blockedReasonFor({ manifest_version: 3, permissions: ['proxy'] })).toBe(PROXY_BLOCKED_MESSAGE)
    expect(blockedReasonFor({ manifest_version: 3, optional_permissions: ['proxy'] })).toBe(PROXY_BLOCKED_MESSAGE)
  })
  it('Manifest V2 is refused, plain MV3 is fine', () => {
    expect(blockedReasonFor({ manifest_version: 2 })).toBe(MV2_BLOCKED_MESSAGE)
    expect(blockedReasonFor({ manifest_version: 3, permissions: ['storage'] })).toBeUndefined()
  })
})

describe('withRetry', () => {
  it('retries once after a dropped download, then succeeds', async () => {
    let calls = 0
    const r = await withRetry(async () => {
      calls++
      if (calls === 1) throw new Error('terminated')
      return 'ok'
    }, 1)
    expect(r).toBe('ok')
    expect(calls).toBe(2)
  })
  it('gives up after the retries are used', async () => {
    let calls = 0
    await expect(withRetry(async () => { calls++; throw new Error('down') }, 1)).rejects.toThrow('down')
    expect(calls).toBe(2)
  })
})

describe('paths and versions', () => {
  it('profile ids become safe directory names', () => {
    expect(profileDirName('persist:space-ab12')).toBe('persist_space-ab12')
    expect(profileDirName('../x')).toBe('___x')
  })
  it('picks the newest version directory numerically', () => {
    expect(newestVersionDir(['1.9.0_0', '1.10.0_0', '1.2.0_1'])).toBe('1.10.0_0')
    expect(newestVersionDir([])).toBeNull()
  })
})

describe('UI IPC sender gate', () => {
  it('refuses web/profile sessions and chrome-extension URLs', () => {
    expect(isUntrustedUiSender({ inWebSession: true, url: 'https://example.com' })).toBe(true)
    expect(isUntrustedUiSender({ inWebSession: false, url: 'chrome-extension://abc/popup.html' })).toBe(true)
    expect(isUntrustedUiSender({ inWebSession: false, url: 'file:///app/chrome.html', frameUrl: 'chrome-extension://abc/x.html' })).toBe(true)
  })
  it("lets Lumen's own renderers through", () => {
    expect(isUntrustedUiSender({ inWebSession: false, url: 'file:///app/out/renderer/chrome.html' })).toBe(false)
    expect(isUntrustedUiSender({ inWebSession: false, url: 'http://localhost:5173/overlay.html', frameUrl: 'http://localhost:5173/overlay.html' })).toBe(false)
  })
})
