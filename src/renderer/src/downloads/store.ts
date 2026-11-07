import { create } from 'zustand'
import type { DownloadEntry } from '../../../shared/downloads'

interface DownloadsStore {
  items: DownloadEntry[]
  set: (items: DownloadEntry[]) => void
}

/** Mirror of main's download list (pushed on change, progress throttled in main). */
export const useDownloads = create<DownloadsStore>((set) => ({
  items: [],
  set: (items) => set({ items }),
}))

export function connectDownloads(): void {
  const api = window.browserAPI
  api.on('downloads:update', (p) => useDownloads.getState().set(p.items))
  void api.invoke('downloads:list').then((items) => useDownloads.getState().set(items))
}
