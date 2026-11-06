import { create } from 'zustand'
import type { UiState } from '../../../shared/ipc'

interface UiStore {
  state: UiState | null
  set: (s: UiState) => void
}

/** Mirror of main's state. Main is the source of truth; renderers only send intents. */
export const useUi = create<UiStore>((set) => ({
  state: null,
  set: (state) => set({ state }),
}))

export function connectUiStore(): void {
  const api = window.browserAPI
  api.on('state:update', (s) => useUi.getState().set(s))
  void api.invoke('state:get').then((s) => useUi.getState().set(s))
}
