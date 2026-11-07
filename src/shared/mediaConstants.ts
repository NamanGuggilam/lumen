/**
 * Media preload ⇄ main constants. Kept dependency-free on purpose: the sandboxed media preload
 * must bundle self-contained (it may not share a chunk with the UI preload).
 */
export const MEDIA_STATE_CHANNEL = 'lumen:media-state'
export const MEDIA_CONTROL_CHANNEL = 'lumen:media-control'
export const MEDIA_ACTIONS = ['play', 'pause', 'next', 'previous'] as const
export type MediaAction = (typeof MEDIA_ACTIONS)[number]
export const MEDIA_LIMITS = { text: 300, url: 2048 } as const
export const MEDIA_POLL_MS = 1000
export const MEDIA_DEBOUNCE_MS = 200
