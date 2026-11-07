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
  /**
   * Set when allowPrivate is on: Electron cannot load extensions into private (temporary) Spaces, so the
   * switch is remembered but has no effect. The UI shows this text instead of pretending it works.
   */
  privateNote?: string
  /** Per-Space use: 'all' Spaces (default when absent; e.g. password managers) or only these Space ids. */
  spaces?: 'all' | ID[]
  /** Spaces whose header row shows this extension's icon ("Pin to this Space"). */
  pinnedSpaceIds?: ID[]
  /**
   * Set when `spaces` lists specific Spaces: Spaces sharing a profile share one extension session, so
   * the list is remembered but the extension still runs in every Space of its profile.
   */
  spacesNote?: string
}

/** Shown when "only these Spaces" is chosen for an extension (see ExtensionInfo.spacesNote). */
export const PER_SPACE_UNSUPPORTED_MESSAGE =
  "Spaces that share a profile share one browser session, so an extension can't be switched off in just some of them yet. Your choice is remembered, but the extension still runs in every Space of this profile. Use a separate profile to keep it out of a Space."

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

/** Behaviour values for the extensions service (main). */
export const EXTENSIONS_PUSH_MS = 120
export const EXTENSIONS_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000
/** A dropped download is retried this many times before an install fails. */
export const EXTENSION_DOWNLOAD_RETRIES = 1

/** Shown while "run in private Spaces" is on: Electron has no extension support in temporary sessions. */
export const PRIVATE_UNSUPPORTED_MESSAGE =
  "Lumen can't run extensions in private Spaces yet (the browser engine doesn't allow it there), so this setting has no effect."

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
