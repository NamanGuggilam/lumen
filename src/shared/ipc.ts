import type { CommandId } from './commands'
import type { Settings } from './settings'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface TabState {
  id: string
  url: string
  title: string
  favicon?: string
  loading: boolean
  /** Staged estimate: start 0.1 → commit 0.3 → DOM ready 0.7 → done 1. Electron exposes no byte progress. */
  progress: number
  canGoBack: boolean
  canGoForward: boolean
  crashed: boolean
}

export interface UiState {
  platform: string
  tab: TabState | null
  sidebar: { width: number; collapsed: boolean }
  settings: Settings
}

export type OverlayKind = 'url'

export interface OverlayShowPayload {
  kind: OverlayKind
  seq: number
  url: string
  /** Where the page sits in window coordinates, so the overlay can align to it. */
  contentRect: Rect
  style: 'glass' | 'solid'
}

export interface OverlaySnapshot {
  seq: number
  dataUrl: string
  rect: Rect
}

/** Renderer → main request/response channels: [payload, result]. */
export interface InvokeMap {
  'state:get': [void, UiState]
  'layout:setContentRect': [Rect, void]
  'layout:setSidebar': [{ width?: number; collapsed?: boolean }, void]
  'tab:navigate': [{ tabId?: string; input: string }, void]
  'tab:back': [{ tabId?: string }, void]
  'tab:forward': [{ tabId?: string }, void]
  'tab:reload': [{ tabId?: string }, void]
  'tab:stop': [{ tabId?: string }, void]
  'overlay:close': [void, void]
  'overlay:painted': [{ seq: number }, void]
  'command:run': [{ id: CommandId }, void]
  'clipboard:writeText': [{ text: string }, void]
  'window:control': [{ action: 'minimize' | 'maximize' | 'close' }, void]
}

/** Main → renderer push channels. */
export interface EventMap {
  'state:update': UiState
  'overlay:show': OverlayShowPayload
  'overlay:snapshot': OverlaySnapshot
  'overlay:hide': void
}

export type InvokeChannel = keyof InvokeMap
export type EventChannel = keyof EventMap

export const INVOKE_CHANNELS: readonly InvokeChannel[] = [
  'state:get',
  'layout:setContentRect',
  'layout:setSidebar',
  'tab:navigate',
  'tab:back',
  'tab:forward',
  'tab:reload',
  'tab:stop',
  'overlay:close',
  'overlay:painted',
  'command:run',
  'clipboard:writeText',
  'window:control',
]

export const EVENT_CHANNELS: readonly EventChannel[] = ['state:update', 'overlay:show', 'overlay:snapshot', 'overlay:hide']

export interface BrowserAPI {
  platform: string
  invoke<C extends InvokeChannel>(
    channel: C,
    ...payload: InvokeMap[C][0] extends void ? [] : [InvokeMap[C][0]]
  ): Promise<InvokeMap[C][1]>
  on<C extends EventChannel>(channel: C, cb: (data: EventMap[C]) => void): () => void
}
