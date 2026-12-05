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
