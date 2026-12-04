/**
 * Site permissions: pure decision logic (no Electron). Nothing is ever granted without an explicit
 * user Allow or a remembered Allow for the exact origin + permission.
 */

export const PROMPT_KINDS = ['camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read', 'display-capture'] as const
export type PromptKind = (typeof PROMPT_KINDS)[number]

/** Screen capture is chosen per use (a specific screen/window), so it is never remembered. */
export const REMEMBERABLE_KINDS: readonly PromptKind[] = ['camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read']

export type PermissionDecision = 'allow' | 'deny'

export interface SitePermission {
  origin: string
  permission: PromptKind
  decision: PermissionDecision
  updatedAt: number
}

export const KIND_LABEL: Record<PromptKind, string> = {
  camera: 'Camera',
  microphone: 'Microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  'clipboard-read': 'Clipboard',
  'display-capture': 'Screen sharing',
}

/** Sentence fragment for "<origin> wants to …". */
export const KIND_VERB: Record<PromptKind, string> = {
  camera: 'use your camera',
  microphone: 'use your microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  'clipboard-read': 'see text and images you copy',
  'display-capture': 'share your screen',
}

export function isPromptKind(v: string): v is PromptKind {
  return (PROMPT_KINDS as readonly string[]).includes(v)
}

/** Permissions granted without asking (as Chrome does). */
export const AUTO_ALLOW: ReadonlySet<string> = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'])

/**
 * Electron permission name (+ media types) → prompt kinds, or null when the permission is never
 * promptable (denied outright). `media` with no usable type is not promptable.
 */
export function kindsFor(permission: string, mediaTypes?: readonly string[]): PromptKind[] | null {
  switch (permission) {
    case 'media': {
      const kinds: PromptKind[] = []
      if (mediaTypes?.includes('video')) kinds.push('camera')
      if (mediaTypes?.includes('audio')) kinds.push('microphone')
      return kinds.length ? kinds : null
    }
    case 'geolocation':
      return ['geolocation']
    case 'notifications':
      return ['notifications']
    case 'clipboard-read':
      return ['clipboard-read']
    case 'display-capture':
      return ['display-capture']
    default:
      return null
  }
}

/** Origin of an http(s) URL, else null. Opaque origins (data:, file:, about:) never get permissions. */
export function originOf(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null
  } catch {
    return null
  }
}

/** Only persistent Space partitions may store decisions; Private Spaces (in-memory) never do. */
export function isPersistentPartition(partition: string): boolean {
  return partition.startsWith('persist:')
}

export type Lookup = (origin: string, kind: PromptKind) => PermissionDecision | undefined

/** deny if any kind is remembered as blocked; allow only if every kind is remembered as allowed; else ask. */
export function resolveRequest(origin: string | null, kinds: readonly PromptKind[], lookup: Lookup): 'allow' | 'deny' | 'ask' {
  if (!origin || kinds.length === 0) return 'deny'
  const found = kinds.map((k) => lookup(origin, k))
  if (found.includes('deny')) return 'deny'
  if (found.every((d) => d === 'allow')) return 'allow'
  return 'ask'
}

/**
 * Permission *check* (no prompting): true only for the auto-allow set or a remembered Allow.
 * `mediaType: 'unknown'` (enumerateDevices etc.) is denied.
 */
export function checkAllowed(
  permission: string,
  origin: string | null,
  lookup: Lookup,
  mediaType?: 'video' | 'audio' | 'unknown',
): boolean {
  if (AUTO_ALLOW.has(permission)) return true
  if (!origin) return false
  // Screen capture is gated by the picker (the display-media handler), never by a stored decision.
  if (permission === 'display-capture') return true
  const kinds = kindsFor(permission, permission === 'media' && mediaType && mediaType !== 'unknown' ? [mediaType] : undefined)
  if (!kinds) return false
  return kinds.every((k) => lookup(origin, k) === 'allow')
}

/** Which decisions to persist for an answered prompt. */
export function decisionsToStore(kinds: readonly PromptKind[], decision: PermissionDecision, remember: boolean): { kind: PromptKind; decision: PermissionDecision }[] {
  if (!remember) return []
  return kinds.filter((k) => REMEMBERABLE_KINDS.includes(k)).map((kind) => ({ kind, decision }))
}

/** Settings page: decisions grouped by site, sites alphabetical, permissions in a fixed order. */
export function groupBySite(list: readonly SitePermission[]): { origin: string; items: SitePermission[] }[] {
  const by = new Map<string, SitePermission[]>()
  for (const p of list) by.set(p.origin, [...(by.get(p.origin) ?? []), p])
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([origin, items]) => ({ origin, items: items.sort((a, b) => PROMPT_KINDS.indexOf(a.permission) - PROMPT_KINDS.indexOf(b.permission)) }))
}

// ── per-tab prompt queue ────────────────────────────────────────────────────

export interface QueuedPrompt {
  id: string
  /** The tab's WebContents id: a prompt belongs to one tab and never blocks the others. */
  group: number
}

/** FIFO per group. Only the active group's head is ever shown. */
export class PromptQueue<T extends QueuedPrompt> {
  private readonly items: T[] = []

  add(item: T): void {
    this.items.push(item)
  }

  head(group: number | null): T | undefined {
    return group === null ? undefined : this.items.find((i) => i.group === group)
  }

  pending(group: number): number {
    return this.items.filter((i) => i.group === group).length
  }

  remove(id: string): T | undefined {
    const at = this.items.findIndex((i) => i.id === id)
    return at < 0 ? undefined : this.items.splice(at, 1)[0]
  }

  /** Remove and return everything for a group (tab navigated or closed). */
  drop(group: number): T[] {
    const gone = this.items.filter((i) => i.group === group)
    for (const g of gone) this.items.splice(this.items.indexOf(g), 1)
    return gone
  }

  dropAll(): T[] {
    return this.items.splice(0)
  }
}

// ── prompt IPC payloads ─────────────────────────────────────────────────────

export interface ScreenSource {
  id: string
  name: string
  kind: 'screen' | 'window'
  /** Small PNG data URL. */
  thumbnail: string
}

export interface PermissionPromptPayload {
  requestId: string
  origin: string
  kinds: PromptKind[]
  canRemember: boolean
  /** The user opened this from a menu (the site did not ask): no checkbox, the answer is saved. */
  manual?: boolean
  /** Other prompts waiting in this tab. */
  waiting: number
  /** display-capture only: what the user may share. */
  sources?: ScreenSource[]
}
