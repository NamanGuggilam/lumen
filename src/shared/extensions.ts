/** Chrome extensions (Phase 7): shared types for main <-> UI. No Electron imports. */
import type { ID } from './model'

export interface ExtensionAction {
  title: string
  /** data: URL of the toolbar icon (16/32px). */
  icon: string | null
  badgeText: string
  badgeColor: string | null
  hasPopup: boolean
}

export interface ExtensionInfo {
  id: string
  name: string
  version: string
  /** data: URL (best size available, ≤ 48px) or null. */
  icon: string | null
  /** Profile this install belongs to. */
  profileId: ID
  enabled: boolean
  /** Shown in the sidebar header (at most MAX_PINNED_EXTENSIONS per profile). */
  pinned: boolean
  /** Also runs in private Spaces (off by default, like Chrome). */
  allowPrivate: boolean
  /** Plain-language permission lines (see describePermissions). */
  permissions: string[]
  action: ExtensionAction | null
  /** Set when Lumen refuses to run it (e.g. needs chrome.proxy). */
  blockedReason?: string
}

export interface InstallPreview {
  id: string
  name: string
  version: string
  icon: string | null
  permissions: string[]
  /** Present when the install will be refused; the card shows it instead of an Install button. */
  blockedReason?: string
}

export const MAX_PINNED_EXTENSIONS = 3

/** Friendly refusal for extensions that need chrome.proxy (a stub in Electron: would fake "connected"). */
export const PROXY_BLOCKED_MESSAGE =
  "VPN extensions can't protect traffic in Lumen yet. Use the VPN's desktop app instead; it covers Lumen automatically."

/** Chrome Web Store link or bare 32-char id -> extension id, else null. */
export function parseWebStoreInput(input: string): string | null {
  const s = input.trim()
  const m = /(?:^|\/)([a-p]{32})(?:[/?#]|$)/.exec(s)
  return m ? m[1]! : null
}

export interface ExtensionsUpdate {
  profileId: ID
  extensions: ExtensionInfo[]
}

/** Runtime chrome.permissions.request / install consent shown in the overlay. */
export interface ExtensionPermissionPrompt {
  requestId: string
  extension: { id: string; name: string; icon: string | null }
  /** Plain-language lines. */
  permissions: string[]
  kind: 'install' | 'runtime'
}
