/**
 * The multi-selection of tabs (Cmd-click or Shift-click), shared by the tab bar and the sidebar's tab list so a run
 * picked in one shows in the other. Renderer-only state: nothing is selected after a reload.
 */
import { useSyncExternalStore } from 'react'
import { rangeOfIds } from '../../../shared/tabStrip'

export interface TabSelection {
  ids: ReadonlySet<string>
  anchor: string | null
}

const EMPTY: TabSelection = { ids: new Set(), anchor: null }
let state: TabSelection = EMPTY
const listeners = new Set<() => void>()
const set = (next: TabSelection) => {
  state = next
  listeners.forEach((l) => l())
}

/** Select every tab from the last selected one (or `fallbackAnchor`, the tab you are on) to `id`, in `order`. */
export function pickTab(order: readonly string[], fallbackAnchor: string | null, id: string): void {
  const run = rangeOfIds(order, state.anchor ?? fallbackAnchor, id)
  set({ ids: new Set([...state.ids, ...run]), anchor: id })
}

export function clearTabSelection(): void {
  if (state.ids.size) set(EMPTY)
}

export function useTabSelection(): TabSelection {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  )
}

/** Of `tabs` (in the order they are shown), the selected ones. */
export function pickedOf<T extends { id: string }>(tabs: readonly T[]): T[] {
  return tabs.filter((t) => state.ids.has(t.id))
}

/** Copy the links of the selected tabs, one per line, in the order they are shown. */
export function copyPickedLinks(tabs: readonly { id: string; url: string }[]): void {
  const text = pickedOf(tabs)
    .map((t) => t.url)
    .join('\n')
  if (!text) return
  const api = (window as { browserAPI?: { invoke(channel: 'clipboard:writeText', payload: { text: string }): Promise<void> } }).browserAPI
  void api?.invoke('clipboard:writeText', { text })?.catch(() => {})
}
