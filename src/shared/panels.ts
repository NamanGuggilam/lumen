/**
 * Right-panel host + Now Playing: presets, constants and the IPC contract.
 *
 * Panel channels travel over the normal `window.browserAPI` bridge once the
 * integrator adds them to `INVOKE_CHANNELS` / `EVENT_CHANNELS` in ipc.ts.
 * The two media channels are NOT part of browserAPI: they are raw
 * `ipcRenderer.send` / `webContents.send` between the media preload and main.
 */
import { NOTE_MAX_CHARS, type NotesUiState } from './notes'
import { z } from 'zod'
import type { Rect } from './ipc'
import type { ID, MusicPreset, NowPlaying, PanelDef } from './model'
import { looksLikeUrl } from './url'
import type { ReadLaterItem } from './readLater'

// ── music presets ───────────────────────────────────────────────────────────
type FixedPreset = Exclude<MusicPreset, 'custom'>

export const MUSIC_PRESETS: Record<FixedPreset, { label: string; url: string }> = {
  spotify: { label: 'Spotify', url: 'https://open.spotify.com/' },
  'youtube-music': { label: 'YouTube Music', url: 'https://music.youtube.com/' },
  'apple-music': { label: 'Apple Music', url: 'https://music.apple.com/' },
  soundcloud: { label: 'SoundCloud', url: 'https://soundcloud.com/' },
}

export const DEFAULT_MUSIC_PRESET: FixedPreset = 'spotify'

/** Every music choice in display order (custom last), with its label. */
export const MUSIC_SERVICE_LABELS: Record<MusicPreset, string> = {
  spotify: 'Spotify',
  'youtube-music': 'YouTube Music',
  'apple-music': 'Apple Music',
  soundcloud: 'SoundCloud',
  custom: 'Custom',
}

/** Panel title for a music service (custom: the site's host, else "Music"). */
export function musicPanelTitle(service: MusicPreset, customUrl: string): string {
  if (service !== 'custom') return MUSIC_SERVICE_LABELS[service]
  const u = normalizePanelUrl(customUrl)
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : MUSIC_PANEL_TITLE
  } catch {
    return MUSIC_PANEL_TITLE
  }
}

/**
 * Reconcile saved panels with the chosen music services (pure). Keeps each existing music panel's id,
 * position, size and title; drops panels for services no longer chosen; gives an old service-less
 * Music panel the first unclaimed service; appends new services after the last music panel (or first).
 */
export function reconcileMusicPanels(defs: readonly PanelDef[], services: readonly MusicPreset[], make: (service: MusicPreset) => PanelDef): PanelDef[] {
  const wanted = [...new Set(services)]
  const claimed = new Set<MusicPreset>()
  const out: PanelDef[] = []
  for (const d of defs) {
    if (d.kind !== 'music') {
      out.push(d)
      continue
    }
    let service = d.service
    if (!service) service = wanted.find((s) => !claimed.has(s) && !defs.some((x) => x.kind === 'music' && x.service === s))
    if (service && wanted.includes(service) && !claimed.has(service)) {
      claimed.add(service)
      out.push(d.service === service ? d : { ...d, service })
    }
  }
  const missing = wanted.filter((s) => !claimed.has(s))
  if (missing.length) {
    let at = -1
    out.forEach((d, i) => d.kind === 'music' && (at = i))
    out.splice(at + 1, 0, ...missing.map(make))
  }
  return out.map((d, i) => ({ ...d, order: i }))
}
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
/** Resize grip along the panel's inner edge, left uncovered by the page (mirrors --panel-grip in tokens.css). */
export const PANEL_GRIP_PX = 6
/** Mirrors settings.rightPanel.width bounds (zod enforces them in main). */
export const PANEL_WIDTH_MIN = 280
export const PANEL_WIDTH_MAX = 2400 // hard ceiling; the real cap is settings.rightPanel.maxFraction of the window

/**
 * Width of the icon rail: the column of site icons on the panel's outer edge. Hovering the window edge shows only
 * the rail; clicking an icon opens that site beside it. (Mirrors --panel-rail in tokens.css.)
 */
export const PANEL_RAIL_WIDTH = 52

/**
 * Where the web view goes inside an open panel's frame rect: under the header, beside the rail (which sits on the
 * panel's outer edge: the right for a right-side panel). Pure helper for the integrator.
 */
export function webRectFor(frame: Rect, side: 'left' | 'right' = 'right'): Rect {
  const h = Math.min(PANEL_STRIP_HEIGHT, frame.height)
  // The page leaves the grip strip on the panel's inner edge uncovered, so it can be dragged at any height.
  const g = Math.min(PANEL_GRIP_PX, frame.width)
  const rail = Math.min(PANEL_RAIL_WIDTH, Math.max(0, frame.width - g))
  return { x: frame.x + (side === 'right' ? g : rail), y: frame.y + h, width: Math.max(0, frame.width - g - rail), height: Math.max(0, frame.height - h) }
}

/** The frame rect while only the rail shows (no site open). */
export function railFrameRect(i: { side: 'left' | 'right'; window: { width: number; height: number }; inset: number }): Rect {
  const w = Math.min(PANEL_RAIL_WIDTH, Math.max(0, i.window.width - i.inset * 2))
  return { x: i.side === 'right' ? i.window.width - w - i.inset : i.inset, y: i.inset, width: w, height: Math.max(0, i.window.height - i.inset * 2) }
}

/** Drag-resize cap: a fraction of the window (settings.rightPanel.maxFraction, default 60%). */
export function maxPanelWidth(windowWidth: number, maxFraction: number): number {
  return Math.max(PANEL_WIDTH_MIN, Math.round(windowWidth * maxFraction))
}

export function clampPanelWidth(width: number, windowWidth = Infinity, maxFraction = 0.6): number {
  const max = Number.isFinite(windowWidth) ? Math.min(PANEL_WIDTH_MAX, maxPanelWidth(windowWidth, maxFraction)) : PANEL_WIDTH_MAX
  return Math.min(max, Math.max(PANEL_WIDTH_MIN, Math.round(width)))
}

// ── panel sizes ─────────────────────────────────────────────────────────────
export type PanelSize = 'mini' | 'wide' | 'full'
export const PANEL_SIZE_LABELS: Record<PanelSize, string> = { mini: 'Mini', wide: 'Wide', full: 'Full' }

/** Expand button: Mini → Wide → Full → Mini. */
export function nextPanelSize(s: PanelSize): PanelSize {
  return s === 'mini' ? 'wide' : s === 'wide' ? 'full' : 'mini'
}
/** Esc: one step down (Full → Wide → Mini). */
export function smallerPanelSize(s: PanelSize): PanelSize {
  return s === 'full' ? 'wide' : 'mini'
}
/** Remembered size, or the default: Music (Spotify & co. need room) opens Wide, others Mini. */
export function panelSizeOf(def: Pick<PanelDef, 'kind' | 'size'> | undefined): PanelSize {
  return def?.size ?? (def?.kind === 'music' ? 'wide' : 'mini')
}

export interface PanelGeometryInput {
  size: PanelSize
  side: 'left' | 'right'
  window: { width: number; height: number }
  /** Inset from the window edge (page inset when floating, 0 when docked flush). */
  inset: number
  /** The Mini width (settings.rightPanel.width). */
  miniWidth: number
  /** The page card area (window coordinates). Full covers it. */
  content: Rect
  wideFraction: number
  maxFraction: number
}

/** The panel frame rect for a size. Wide floats over the page; Full covers the whole page area. */
export function panelFrameRect(i: PanelGeometryInput): Rect {
  const { width: W, height: H } = i.window
  const y = i.inset
  const h = Math.max(0, H - i.inset * 2)
  const mini = Math.min(clampPanelWidth(i.miniWidth, W, i.maxFraction), Math.max(0, W - i.inset * 2))
  if (i.size === 'full') {
    if (i.side === 'right') return { x: i.content.x, y, width: Math.max(mini, W - i.inset - i.content.x), height: h }
    return { x: i.inset, y, width: Math.max(mini, i.content.x + i.content.width - i.inset), height: h }
  }
  const w = i.size === 'wide' ? Math.min(Math.max(mini, Math.round(W * i.wideFraction)), Math.max(0, W - i.inset * 2)) : mini
  return { x: i.side === 'right' ? W - w - i.inset : i.inset, y, width: w, height: h }
}

// ── media preload ⇄ main (raw ipc, not browserAPI) ──────────────────────────
export * from './mediaConstants'
import type { MediaAction } from './mediaConstants'

// ── frame renderer ⇄ main ───────────────────────────────────────────────────
export type PanelForm = { kind: 'add' } | { kind: 'rename'; id: ID } | null

export interface PanelUiState {
  /** 'frame' = switcher strip + web view area; 'pill' = the Now Playing pill. */
  mode: 'frame' | 'pill'
  panels: PanelDef[]
  activeId: ID | null
  /** A site (or the add form) is open beside the rail. False = only the icon rail shows. */
  open: boolean
  /** Unread count per site, read from its page title; shown as a badge on its rail icon. */
  badges?: Record<ID, number>
  /** Which window edge the panel is on (the rail hugs it). */
  side: 'left' | 'right'
  /** Open inline form (the web view is hidden meanwhile so the form is visible). */
  form: PanelForm
  /** True when no Music panel exists (the add form then offers "Add Music"). */
  canAddMusic: boolean
  /** Size the active panel is shown at right now (drives the Expand button). */
  activeSize: PanelSize
  nowPlaying: NowPlaying | null
  /** The Read Later list (drawn when the Read Later panel is active). */
  readLater: ReadLaterItem[]
  /** The History tool: recent pages, or the matches for `historyQuery`. */
  history?: PanelHistoryItem[]
  historyQuery?: string
  /** The Notes panel: the current page's note and the other notes. */
  notes: NotesUiState | null
}

/** Built-in History tool in the rail. */
export const HISTORY_PANEL_ID = 'lumen:history'
export const HISTORY_PANEL_TITLE = 'History'
export const HISTORY_PANEL_MAX = 80
export interface PanelHistoryItem {
  url: string
  title: string
  lastVisitAt: number
}

/** "Today", "Yesterday", or the date: the group a visit is listed under. */
export function dayLabel(at: number, now: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  const d = Math.round((day(now) - day(at)) / 86_400_000)
  if (d <= 0) return 'Today'
  if (d === 1) return 'Yesterday'
  return new Date(at).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}


export type PillAction = 'toggle' | 'next' | 'previous' | 'reveal'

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
  /** Expand button: show the active panel at this size (remembered per panel). */
  'panel:setSize': [{ size: PanelSize }, void]
  /** Read Later: open a saved page in a new tab (current Space) / remove it from the list. */
  'panel:readLaterOpen': [{ id: ID }, void]
  'panel:readLaterRemove': [{ id: ID }, void]
  /** Notes: save the current page's note (empty deletes) / open a noted page in a new tab / delete a note. */
  'panel:noteSave': [{ key: string; text: string }, void]
  'panel:noteOpen': [{ key: string }, void]
  'panel:noteDelete': [{ key: string }, void]
  /** Claude panel: put the current page (or its selection) into Claude's message box. */
  'panel:claudeSendPage': [void, void]
  /** Notes: switch between This page and My notes. */
  'panel:notesView': [{ view: 'page' | 'mine' }, void]
  /** My notes: new (opens it), open one (null = back to the list), save as you type, delete, search. */
  'panel:myNoteNew': [void, void]
  'panel:myNoteOpen': [{ id: string | null }, void]
  'panel:myNoteSave': [{ id: string; text: string }, void]
  'panel:myNoteDelete': [{ id: string }, void]
  'panel:myNotesQuery': [{ query: string }, void]
  'panel:reload': [{ id: ID }, void]
  /** Header buttons of the open site: back, forward, or back to the site's own address. */
  'panel:nav': [{ action: 'back' | 'forward' | 'home' }, void]
  /** Close the open site (the rail stays). */
  'panel:close': [void, void]
  /** History tool: filter the list / open a page in a new tab. */
  'panel:historyQuery': [{ query: string }, void]
  'panel:historyOpen': [{ url: string }, void]
}
export interface PanelEventMap {
  'panel:state': PanelUiState
}
export type PanelInvokeChannel = keyof PanelInvokeMap
export type PanelEventChannel = keyof PanelEventMap

export { PANEL_EVENT_CHANNELS, PANEL_INVOKE_CHANNELS } from './panelChannels'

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
  'panel:pill': z.object({ action: z.enum(['toggle', 'next', 'previous', 'reveal']) }),
  'panel:setSize': z.object({ size: z.enum(['mini', 'wide', 'full']) }),
  'panel:readLaterOpen': z.object({ id }),
  'panel:readLaterRemove': z.object({ id }),
  'panel:noteSave': z.object({ key: z.string().max(4096), text: z.string().max(NOTE_MAX_CHARS) }),
  'panel:noteOpen': z.object({ key: z.string().max(4096) }),
  'panel:noteDelete': z.object({ key: z.string().max(4096) }),
  'panel:claudeSendPage': z.undefined(),
  'panel:notesView': z.object({ view: z.enum(['page', 'mine']) }),
  'panel:myNoteNew': z.undefined(),
  'panel:myNoteOpen': z.object({ id: id.nullable() }),
  'panel:myNoteSave': z.object({ id, text: z.string().max(NOTE_MAX_CHARS) }),
  'panel:myNoteDelete': z.object({ id }),
  'panel:myNotesQuery': z.object({ query: z.string().max(200) }),
  'panel:reload': z.object({ id }),
  'panel:nav': z.object({ action: z.enum(['back', 'forward', 'home']) }),
  'panel:close': z.undefined(),
  'panel:historyQuery': z.object({ query: z.string().max(200) }),
  'panel:historyOpen': z.object({ url: z.string().max(32_768) }),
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
