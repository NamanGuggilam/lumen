/**
 * TEST-ONLY fake ExtensionsApi (LUMEN_TEST=1 and LUMEN_FAKE_EXTENSIONS=1). Lets the extensions UI and its
 * e2e tests run without the real core. Drop this file (and its call in index.ts) once the core lands.
 */
import { session } from 'electron'
import { MAX_PINNED_EXTENSIONS, PER_SPACE_UNSUPPORTED_MESSAGE, PROXY_BLOCKED_MESSAGE, parseWebStoreInput, type ExtensionInfo, type InstallPreview } from '../../shared/extensions'
import type { Rect } from '../../shared/ipc'
import type { ExtensionsApi } from './api'
import { setExtensionsApi } from './api'
import { broadcastExtensionsUpdate, openExtensionPopup, showExtensionPermission } from './popupHost'

const icon = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 40% 48%)"/></svg>`)}`

export const FAKE_IDS = { tidy: 'a'.repeat(32), price: 'b'.repeat(32), vpn: 'c'.repeat(32), fresh: 'd'.repeat(32), reader: 'e'.repeat(32) }

const POPUP_HTML = `<!doctype html><meta charset="utf-8"><title>popup</title><body style="margin:0;font:13px sans-serif"><div id="box" style="width:300px;height:180px;padding:12px;box-sizing:border-box">Fake popup</div>`

function seed(profileId: string): ExtensionInfo[] {
  const base = { version: '1.0.0', profileId, enabled: true, allowPrivate: false, permissions: ['Read and change your data on all websites'], action: null }
  return [
    { ...base, id: FAKE_IDS.tidy, name: 'Tidy Tabs', icon: icon(150), pinned: true, action: { title: 'Tidy Tabs', icon: null, badgeText: '', badgeColor: null, hasPopup: true } },
    { ...base, id: FAKE_IDS.price, name: 'Price Tracker', icon: icon(30), pinned: false, version: '2.3.1', permissions: ['Read your browsing history'], action: { title: 'Price Tracker', icon: null, badgeText: '3', badgeColor: null, hasPopup: false } },
    { ...base, id: FAKE_IDS.reader, name: 'Reader Mode', icon: icon(260), pinned: false, permissions: ['Read and change your data on the sites you open it on'] },
    { ...base, id: FAKE_IDS.vpn, name: 'Safe VPN', icon: icon(210), pinned: false, enabled: false, permissions: ['Control your proxy settings'], blockedReason: PROXY_BLOCKED_MESSAGE },
  ]
}

export interface FakeExtensionsHandle {
  calls: { fn: string; args: unknown[] }[]
  /** Show a runtime permission card in a window. */
  prompt(windowId: number, requestId?: string): void
}

export function installFakeExtensions(): FakeExtensionsHandle {
  const lists = new Map<string, ExtensionInfo[]>()
  const get = (profileId: string) => {
    if (!lists.has(profileId)) lists.set(profileId, seed(profileId))
    return lists.get(profileId)!
  }
  const push = (profileId: string) => broadcastExtensionsUpdate({ profileId, extensions: get(profileId).map((e) => ({ ...e })) })
  const handle: FakeExtensionsHandle = {
    calls: [],
    prompt: (windowId, requestId = 'fake-req') =>
      showExtensionPermission(windowId, {
        requestId,
        extension: { id: FAKE_IDS.tidy, name: 'Tidy Tabs', icon: icon(150) },
        permissions: ['Read and change your data on github.com', 'Show notifications'],
        kind: 'runtime',
      }),
  }
  const log = (fn: string, ...args: unknown[]) => handle.calls.push({ fn, args })
  const find = (id: string, profileId: string) => get(profileId).find((e) => e.id === id)

  const api: ExtensionsApi = {
    list: (profileId) => get(profileId).map((e) => ({ ...e })),
    async installPreview(input, profileId) {
      log('installPreview', input, profileId)
      const id = parseWebStoreInput(input)
      if (!id) return { ok: false, error: "That doesn't look like a Chrome Web Store link or extension id." }
      const known = find(id, profileId)
      const preview: InstallPreview = known
        ? { id, name: known.name, version: known.version, icon: known.icon, permissions: known.permissions, blockedReason: known.blockedReason }
        : { id, name: 'Fresh Notes', version: '0.9.0', icon: icon(280), permissions: ['Read and change your data on all websites', 'Talk to apps on this Mac'] }
      return { ok: true, preview }
    },
    async install(id, profileId) {
      log('install', id, profileId)
      if (find(id, profileId)) return { ok: false, error: 'Already installed.' }
      get(profileId).push({ id, name: 'Fresh Notes', version: '0.9.0', icon: icon(280), profileId, enabled: true, pinned: false, allowPrivate: false, permissions: ['Read and change your data on all websites'], action: null })
      push(profileId)
      return { ok: true }
    },
    async uninstall(id, profileId) {
      log('uninstall', id, profileId)
      lists.set(profileId, get(profileId).filter((e) => e.id !== id))
      push(profileId)
    },
    setEnabled(id, profileId, enabled) {
      log('setEnabled', id, profileId, enabled)
      const e = find(id, profileId)
      if (e && !e.blockedReason) e.enabled = enabled
      push(profileId)
    },
    setPinned(id, profileId, pinned) {
      log('setPinned', id, profileId, pinned)
      const e = find(id, profileId)
      if (!e) return { ok: false, error: 'Not installed.' }
      if (pinned && get(profileId).filter((x) => x.pinned).length >= MAX_PINNED_EXTENSIONS) return { ok: false, error: `You can pin up to ${MAX_PINNED_EXTENSIONS} extensions.` }
      e.pinned = pinned
      push(profileId)
      return { ok: true }
    },
    setAllowPrivate(id, profileId, allow) {
      log('setAllowPrivate', id, profileId, allow)
      const e = find(id, profileId)
      if (e) e.allowPrivate = allow
      push(profileId)
    },
    setSpaces(id, profileId, spaces) {
      log('setSpaces', id, profileId, spaces)
      const e = find(id, profileId)
      if (!e) return { ok: false, error: 'Not installed.' }
      e.spaces = spaces
      if (spaces !== 'all') e.spacesNote = PER_SPACE_UNSUPPORTED_MESSAGE
      else delete e.spacesNote
      push(profileId)
      return spaces === 'all' ? { ok: true } : { ok: false, error: PER_SPACE_UNSUPPORTED_MESSAGE }
    },
    pinToSpace(id, profileId, spaceId, pinned) {
      log('pinToSpace', id, profileId, spaceId, pinned)
      const e = find(id, profileId)
      if (!e) throw new Error('Not installed.')
      const cur = (e.pinnedSpaceIds ?? []).filter((s) => s !== spaceId)
      e.pinnedSpaceIds = pinned ? [...cur, spaceId] : cur
      push(profileId)
    },
    async checkUpdates() {
      log('checkUpdates')
      return { updated: 0 }
    },
    async activate(windowId: number, id: string, anchor: Rect) {
      log('activate', windowId, id, anchor)
      if (id !== FAKE_IDS.tidy) return
      openExtensionPopup({ windowId, extensionId: id, url: `data:text/html,${encodeURIComponent(POPUP_HTML)}`, session: session.fromPartition('persist:lumen-fake-ext'), anchor })
    },
    respondPermission(requestId, allow) {
      log('respondPermission', requestId, allow)
    },
  }
  setExtensionsApi(api)
  ;(globalThis as Record<string, unknown>).__lumenFakeExt = handle
  return handle
}
