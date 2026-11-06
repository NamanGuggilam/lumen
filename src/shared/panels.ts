/**
 * Right-panel host + Now Playing: presets, constants and the IPC contract.
 *
 * Panel channels travel over the normal `window.browserAPI` bridge once the
 * integrator adds them to `INVOKE_CHANNELS` / `EVENT_CHANNELS` in ipc.ts.
 * The two media channels are NOT part of browserAPI: they are raw
 * `ipcRenderer.send` / `webContents.send` between the media preload and main.
 */
import { z } from 'zod'
import type { Rect } from './ipc'
import type { ID, MusicPreset, NowPlaying, PanelDef } from './model'
import { looksLikeUrl } from './url'

// ── music presets ───────────────────────────────────────────────────────────
type FixedPreset = Exclude<MusicPreset, 'custom'>

export const MUSIC_PRESETS: Record<FixedPreset, { label: string; url: string }> = {
  spotify: { label: 'Spotify', url: 'https://open.spotify.com/' },
  'youtube-music': { label: 'YouTube Music', url: 'https://music.youtube.com/' },
  'apple-music': { label: 'Apple Music', url: 'https://music.apple.com/' },
  soundcloud: { label: 'SoundCloud', url: 'https://soundcloud.com/' },
}

export const DEFAULT_MUSIC_PRESET: FixedPreset = 'spotify'
export const MUSIC_PANEL_TITLE = 'Music'

/** http(s) URL for user input ("example.com" gets https://), or null if it isn't one. */
export function normalizePanelUrl(input: string): string | null {
  const s = input.trim()
  if (!s || s.length > 2048 || !looksLikeUrl(s)) return null
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`
  try {
    const u = new URL(withScheme)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

/** The Music panel's URL for a preset. A bad/empty custom URL falls back to the default preset. */
export function musicUrl(preset: MusicPreset, customUrl: string): string {
  if (preset === 'custom') return normalizePanelUrl(customUrl) ?? MUSIC_PRESETS[DEFAULT_MUSIC_PRESET].url
  return MUSIC_PRESETS[preset].url
}

// ── geometry + timing (single source; not hardcoded in components) ─────────
/** Height of the switcher strip at the top of the panel frame, CSS px. */
export const PANEL_STRIP_HEIGHT = 40
/** Mirrors settings.rightPanel.width bounds (zod enforces them in main). */
export const PANEL_WIDTH_MIN = 280
export const PANEL_WIDTH_MAX = 520
export const MEDIA_POLL_MS = 1000
export const MEDIA_DEBOUNCE_MS = 200

/** Where the web view goes inside a panel frame rect (below the strip). Pure helper for the integrator. */
export function webRectFor(frame: Rect): Rect {
  const h = Math.min(PANEL_STRIP_HEIGHT, frame.height)
  return { x: frame.x, y: frame.y + h, width: frame.width, height: Math.max(0, frame.height - h) }
}

export function clampPanelWidth(width: number): number {
  return Math.min(PANEL_WIDTH_MAX, Math.max(PANEL_WIDTH_MIN, Math.round(width)))
}

// ── media preload ⇄ main (raw ipc, not browserAPI) ──────────────────────────
export const MEDIA_STATE_CHANNEL = 'lumen:media-state'
export const MEDIA_CONTROL_CHANNEL = 'lumen:media-control'
export const MEDIA_ACTIONS = ['play', 'pause', 'next'] as const
export type MediaAction = (typeof MEDIA_ACTIONS)[number]

export const MEDIA_LIMITS = { text: 300, url: 2048 } as const

// ── frame renderer ⇄ main ───────────────────────────────────────────────────
export type PanelForm = { kind: 'add' } | { kind: 'rename'; id: ID } | null

export interface PanelUiState {
  /** 'frame' = switcher strip + web view area; 'pill' = the Now Playing pill. */
  mode: 'frame' | 'pill'
  panels: PanelDef[]
  activeId: ID | null
  /** Open inline form (the web view is hidden meanwhile so the form is visible). */
  form: PanelForm
  /** True when no Music panel exists (the add form then offers "Add Music"). */
  canAddMusic: boolean
  nowPlaying: NowPlaying | null
}

export type PillAction = 'toggle' | 'next' | 'reveal'

export interface PanelInvokeMap {
  'panel:state': [void, PanelUiState]
  'panel:select': [{ id: ID }, void]
  'panel:add': [{ url: string; title?: string }, void]
  'panel:addMusic': [void, void]
  'panel:rename': [{ id: ID; title: string }, void]
  'panel:remove': [{ id: ID }, void]
  'panel:reorder': [{ ids: ID[] }, void]
  'panel:openForm': [{ kind: 'add' }, void]
  'panel:closeForm': [void, void]
  'panel:contextMenu': [{ id: ID }, void]
  /** Resize handle drag: the width the user is asking for (main clamps + persists via settings). */
  'panel:resize': [{ width: number }, void]
  'panel:pill': [{ action: PillAction }, void]
}
export interface PanelEventMap {
  'panel:state': PanelUiState
}
export type PanelInvokeChannel = keyof PanelInvokeMap
export type PanelEventChannel = keyof PanelEventMap

export const PANEL_INVOKE_CHANNELS: readonly PanelInvokeChannel[] = [
  'panel:state',
  'panel:select',
  'panel:add',
  'panel:addMusic',
  'panel:rename',
  'panel:remove',
  'panel:reorder',
  'panel:openForm',
  'panel:closeForm',
  'panel:contextMenu',
  'panel:resize',
  'panel:pill',
]
export const PANEL_EVENT_CHANNELS: readonly PanelEventChannel[] = ['panel:state']

const id = z.string().min(1).max(100)
/** Main validates every panel invoke payload with these. */
export const PANEL_PAYLOAD_SCHEMAS = {
  'panel:state': z.undefined(),
  'panel:select': z.object({ id }),
  'panel:add': z.object({ url: z.string().max(2048), title: z.string().max(100).optional() }),
  'panel:addMusic': z.undefined(),
  'panel:rename': z.object({ id, title: z.string().max(100) }),
  'panel:remove': z.object({ id }),
  'panel:reorder': z.object({ ids: z.array(id).max(100) }),
  'panel:openForm': z.object({ kind: z.literal('add') }),
  'panel:closeForm': z.undefined(),
  'panel:contextMenu': z.object({ id }),
  'panel:resize': z.object({ width: z.number().finite() }),
  'panel:pill': z.object({ action: z.enum(['toggle', 'next', 'reveal']) }),
} as const satisfies Record<PanelInvokeChannel, z.ZodType>

/** Typed view of window.browserAPI for the panel renderer (channels are added to the allowlist by the integrator). */
export interface PanelBridge {
  platform: string
  invoke<C extends PanelInvokeChannel>(
    channel: C,
    ...payload: PanelInvokeMap[C][0] extends void ? [] : [PanelInvokeMap[C][0]]
  ): Promise<PanelInvokeMap[C][1]>
  on<C extends PanelEventChannel>(channel: C, cb: (data: PanelEventMap[C]) => void): () => void
}
