import { useMemo } from 'react'
import type { SidebarActions } from './chrome/sidebar/actions'
import { useUi } from './stores/ui'

const api = window.browserAPI

/** Maps sidebar intents to IPC. Stable identity (sidebar toast timers depend on it). */
export function useSidebarActions(): SidebarActions {
  return useMemo<SidebarActions>(
    () => ({
      activateTab: (tabId) => api.invoke('tab:activate', { tabId }),
      closeTab: (tabId) => api.invoke('tab:close', { tabId }),
      archiveTab: (tabId) => api.invoke('tab:archive', { tabId }),
      newTab: () => api.invoke('command:run', { id: 'tab.new' }),
      moveTab: (tabId, t) => api.invoke('tab:move', { tabId, ...t }),
      pinTab: (tabId) => api.invoke('tab:pin', { tabId }),
      unpinTab: (tabId) => api.invoke('tab:unpin', { tabId }),
      returnHome: (tabId) => api.invoke('tab:returnHome', { tabId }),
      toggleMute: (tabId) => {
        const tab = useUi.getState().state?.tabs.find((t) => t.id === tabId)
        return api.invoke('tab:mute', { tabId, muted: !tab?.muted })
      },
      createFolder: (spaceId, tabIds) => api.invoke('folder:create', { spaceId, tabIds }),
      renameFolder: (folderId, name) => api.invoke('folder:rename', { folderId, name }),
      toggleFolder: (folderId) => api.invoke('folder:toggle', { folderId }),
      deleteFolder: (folderId) => api.invoke('folder:delete', { folderId }),
      activateSpace: (spaceId) => api.invoke('space:activate', { spaceId }),
      createSpace: (input) => api.invoke('space:create', input),
      updateSpace: (spaceId, patch) => api.invoke('space:update', { spaceId, ...patch }),
      deleteSpace: (spaceId) => api.invoke('space:delete', { spaceId }),
      reorderSpaces: (spaceIds) => api.invoke('space:reorder', { spaceIds }),
      restoreArchived: (ids) => api.invoke('archive:restore', { ids }),
      dismissToast: (id) => api.invoke('toast:dismiss', { id }),
      back: () => api.invoke('tab:back', {}),
      forward: () => api.invoke('tab:forward', {}),
      reload: () => api.invoke('tab:reload', {}),
      stop: () => api.invoke('tab:stop', {}),
      setSidebarWidth: (width) => api.invoke('layout:setSidebar', { width }),
      windowControl: (action) => api.invoke('window:control', { action }),
    }),
    [],
  )
}

