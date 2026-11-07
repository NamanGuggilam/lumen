import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { familiesFromFiles, familyFromFontFile } from '../../../src/shared/fontNames'
import {
  denyAllPermissionRequests,
  requestRuntimePermission,
  respondExtensionPermission,
  setPermissionPromptSink,
  setPermissionPromptTimeout,
} from '../../../src/main/extensions/permissionBroker'
import { checkNativeHost } from '../../../src/main/extensions/compat/nativeHost'

const ext = { id: 'a'.repeat(32), name: 'Fixture', manifest: { name: 'Fixture' } } as unknown as Electron.Extension

describe('permission broker', () => {
  afterEach(() => {
    denyAllPermissionRequests()
    setPermissionPromptSink(null)
    setPermissionPromptTimeout(120_000)
    vi.useRealTimers()
  })

  it('never grants without a UI to ask', async () => {
    setPermissionPromptSink(null)
    expect(await requestRuntimePermission(ext, { permissions: ['bookmarks'] })).toBe(false)
  })

  it('emits a runtime prompt with plain-language lines and resolves with the answer', async () => {
    const seen: any[] = []
    setPermissionPromptSink((p) => void seen.push(p))
    const allow = requestRuntimePermission(ext, { permissions: ['bookmarks'], origins: ['https://*.example.com/*'] })
    const prompt = seen[0]
    expect(prompt.kind).toBe('runtime')
    expect(prompt.extension.name).toBe('Fixture')
    expect(prompt.permissions).toEqual(['Read and change your data on example.com', 'Read and change your bookmarks'])
    respondExtensionPermission(prompt.requestId, true)
    expect(await allow).toBe(true)
    expect(seen.at(-1)).toBeNull() // dismissed
    respondExtensionPermission(prompt.requestId, true) // repeated answers are ignored
  })

  it('Deny, a closed window and a timeout all deny', async () => {
    const seen: any[] = []
    setPermissionPromptSink((p) => void seen.push(p))
    const a = requestRuntimePermission(ext, { permissions: ['history'] })
    respondExtensionPermission(seen[0].requestId, false)
    expect(await a).toBe(false)

    setPermissionPromptSink(() => false) // nobody could show it
    expect(await requestRuntimePermission(ext, { permissions: ['history'] })).toBe(false)

    setPermissionPromptSink((p) => void seen.push(p))
    setPermissionPromptTimeout(20)
    expect(await requestRuntimePermission(ext, { permissions: ['history'] })).toBe(false)
  })

  it('deny-all clears outstanding prompts', async () => {
    setPermissionPromptSink(() => {})
    const p = requestRuntimePermission(ext, { permissions: ['history'] })
    denyAllPermissionRequests()
    expect(await p).toBe(false)
  })
})

describe('native messaging host check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lumen-nmh-unit-'))
  const host = join(dir, 'host.sh')
  writeFileSync(host, '#!/bin/sh\n')
  const id = 'b'.repeat(32)
  writeFileSync(join(dir, 'com.lumen.ok.json'), JSON.stringify({ name: 'com.lumen.ok', description: 'd', path: host, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }))
  writeFileSync(join(dir, 'com.lumen.other.json'), JSON.stringify({ name: 'com.lumen.other', description: 'd', path: host, type: 'stdio', allowed_origins: ['chrome-extension://zzz/'] }))
  writeFileSync(join(dir, 'com.lumen.nopath.json'), JSON.stringify({ name: 'com.lumen.nopath', description: 'd', path: join(dir, 'gone'), type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }))

  it('ok when the manifest names the extension and the binary exists', async () => {
    expect(await checkNativeHost('com.lumen.ok', id, [dir])).toEqual({ ok: true })
  })
  it('missing host: Specified native messaging host not found.', async () => {
    expect(await checkNativeHost('com.lumen.missing', id, [dir])).toEqual({ ok: false, error: 'Specified native messaging host not found.' })
    expect(await checkNativeHost('com.lumen.nopath', id, [dir])).toEqual({ ok: false, error: 'Specified native messaging host not found.' })
  })
  it('refused host: forbidden', async () => {
    expect(await checkNativeHost('com.lumen.other', id, [dir])).toEqual({ ok: false, error: 'Access to the specified native messaging host is forbidden.' })
  })
  it('rejects names that could escape the folder', async () => {
    expect(await checkNativeHost('../evil', id, [dir])).toEqual({ ok: false, error: 'Specified native messaging host not found.' })
  })
})

describe('font names', () => {
  it('derives family names from files', () => {
    expect(familyFromFontFile('Helvetica-BoldOblique.ttf')).toBe('Helvetica')
    expect(familyFromFontFile('AndaleMono.ttf')).toBe('Andale Mono')
    expect(familyFromFontFile('readme.txt')).toBeNull()
    expect(familiesFromFiles(['B-Bold.ttf', 'A.otf', 'B-Regular.ttf'])).toEqual(['A', 'B'])
  })
})
