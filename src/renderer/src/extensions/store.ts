import { create } from 'zustand'
import { MAX_PINNED_EXTENSIONS, type ExtensionInfo } from '../../../shared/extensions'
import { useUi } from '../stores/ui'

interface ExtensionsStore {
  /** Extensions of the active Space's profile. */
  list: ExtensionInfo[]
  set: (list: ExtensionInfo[]) => void
}

export const useExtensions = create<ExtensionsStore>((set) => ({ list: [], set: (list) => set({ list }) }))

/** Pinned to this Space and runnable: what the tab column header shows. */
export function headerExtensions(list: readonly ExtensionInfo[], spaceId: string): ExtensionInfo[] {
  return list.filter((e) => e.pinnedSpaceIds?.includes(spaceId) && e.enabled && !e.blockedReason).slice(0, MAX_PINNED_EXTENSIONS)
}

/** Keep the store in step with main: refetch on every 'extensions:update' and when the active Space changes. */
export function connectExtensions(): void {
  const api = window.browserAPI
  let tries = 0
  const refresh = () =>
    void api
      .invoke('extensions:list', {})
      .then((l) => useExtensions.getState().set(l))
      .catch(() => {
        // The extensions service may not be up yet; try again a few times.
        if (tries++ < 6) setTimeout(refresh, 500)
      })
  api.on('extensions:update', () => refresh())
  let space = useUi.getState().state?.activeSpaceId
  useUi.subscribe((s) => {
    if (s.state?.activeSpaceId !== space) {
      space = s.state?.activeSpaceId
      refresh()
    }
  })
  refresh()
}
