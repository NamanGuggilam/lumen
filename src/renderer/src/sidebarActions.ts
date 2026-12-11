import { useMemo } from 'react'
import type { SidebarActions } from './chrome/sidebar/actions'
import { useUi } from './stores/ui'

const api = window.browserAPI

/** Which window edge the tab sidebar sits on (for edge holds). */
const tabsSide = () => useUi.getState().state?.settings.sidebar.side ?? 'left'

/** Maps sidebar intents to IPC. Stable identity (sidebar toast timers depend on it). */
export function useSidebarActions(): SidebarActions {
  return useMemo<SidebarActions>(
    () => ({
      activateTab: (tabId) => api.invoke('tab:activate', { tabId }),
      doneTab: (tabId) => api.invoke('tab:archive', { tabId }),
      closeTab: (tabId) => api.invoke('tab:close', { tabId }),
      newTab: () => api.invoke('command:run', { id: 'tab.new' }),
      moveTab: (tabId, t) => api.invoke('tab:move', { tabId, ...t }),
      addFavorite: (input) => api.invoke('favorites:add', input).then(() => {}),
      removeFavorite: (id) => api.invoke('favorites:remove', { id }),
      moveFavorite: (id, index) => api.invoke('favorites:move', { id, index }),
      openFavorite: (id) => api.invoke('favorites:open', { id }),
      resetFavorite: (id) => api.invoke('favorites:reset', { id }),
      toggleFavoriteMedia: (id) => api.invoke('favorites:media', { id }),
      splitFavorite: (id) => api.invoke('favorites:split', { id }),
      pageOutline: () => api.invoke('page:outline'),
      jumpToHeading: (index) => api.invoke('page:outlineJump', { index }),
      controlNowPlaying: (action) => api.invoke('media:control', { action }),
      recentPages: () => api.invoke('history:recent'),
      openUrl: (url) => api.invoke('palette:execute', { action: { kind: 'open', url } }),
      openUrlBar: () => api.invoke('command:run', { id: 'urlBar.open' }),
      runCommand: (id) => api.invoke('command:run', { id }),
      openPageTools: (anchor) => api.invoke('pagetools:open', { anchor }),
      lockTab: (tabId) => api.invoke('tab:lock', { tabId }),
      unlockTab: (tabId) => api.invoke('tab:unlock', { tabId }),
      returnHome: (tabId) => api.invoke('tab:returnHome', { tabId }),
      toggleMute: (tabId) => {
        const tab = useUi.getState().state?.tabs.find((t) => t.id === tabId)
        return api.invoke('tab:mute', { tabId, muted: !tab?.muted })
      },
      duplicateTab: (tabId) => api.invoke('tab:duplicate', { tabId }),
      renameTab: (tabId, title) => api.invoke('tab:rename', { tabId, title }),
      indentTab: (tabId) => api.invoke('tab:indent', { tabId }),
      outdentTab: (tabId) => api.invoke('tab:outdent', { tabId }),
      setCollapsed: (tabId, collapsed) => api.invoke('tab:setCollapsed', { tabId, collapsed }),
      moveToSpace: (tabId, spaceId) => api.invoke('tab:moveToSpace', { tabId, spaceId }),
      openInSplit: (tabId) => api.invoke('split:open', { tabId }),
      swapSplit: () => api.invoke('split:swap', {}),
      closeSplit: () => api.invoke('split:close', {}),
      dragOverPage: (point) => void api.invoke('drag:page', { point }),
      dropOnPage: (p) => api.invoke('drag:drop', p),
      setFolderStyle: (folderId, style) => api.invoke('folder:setStyle', { folderId, ...style }),
      createFolder: async (input) => {
        try {
          return (await api.invoke('folder:create', { ...input })).folderId
        } catch {
          return null // main side not wired yet: degrade quietly
        }
      },
      renameFolder: (folderId, name) => api.invoke('folder:rename', { folderId, name }),
      setFolderRules: (folderId, rules) => api.invoke('folder:setRules', { folderId, rules }),
      setFolderCollapsed: (folderId, collapsed) => api.invoke('folder:setCollapsed', { folderId, collapsed }),
      deleteFolder: (folderId, closeTabs) => api.invoke('folder:delete', { folderId, closeTabs }),
      moveFolder: (folderId, t) => api.invoke('folder:move', { folderId, ...t }),
      activateSpace: (spaceId) => api.invoke('space:activate', { spaceId }),
      prewarmSpace: (spaceId) => api.invoke('space:prewarm', { spaceId }),
      createSpace: (input) => api.invoke('space:create', input),
      updateSpace: (spaceId, patch) => {
        const { private: _ignored, ...rest } = patch // privacy is chosen at creation only
        return api.invoke('space:update', { spaceId, ...rest })
      },
      setSpaceProfile: (spaceId, profileId) => api.invoke('space:setProfile', { spaceId, profileId }),
      deleteSpace: (spaceId) => api.invoke('space:delete', { spaceId }),
      restoreSpace: (spaceId) => api.invoke('space:restore', { spaceId }),
      restorePanel: (panelId) => api.invoke('panel:restore', { panelId }),
      toggleQuickSearch: () => api.invoke('space:toggleQuick'),
      createProfile: (name) => api.invoke('profiles:create', { name }),
      reorderSpaces: (spaceIds) => api.invoke('space:reorder', { spaceIds }),
      openInbox: () => api.invoke('inbox:open'),
      setSpacePrivate: (spaceId, on) => api.invoke('space:setPrivate', { spaceId, private: on }),
      pinExtensionToSpace: (id, spaceId, pinned) => api.invoke('extensions:pinToSpace', { id, spaceId, pinned }),
      toggleSidebar: () => api.invoke('command:run', { id: 'sidebar.toggle' }),
      openPalette: () => api.invoke('command:run', { id: 'tab.new' }),
      openSettingsSection: (section) => api.invoke('settings:openSection', { section }),
      // Phase 4 snooze (channels exist; main handlers are wired by the integrator).
      snoozeTab: (tabId, until) => api.invoke('tab:snooze', { tabId, until }),
      unsnoozeTab: (tabId) => api.invoke('tab:unsnooze', { tabId }),
      listSnoozed: () => api.invoke('snoozed:list'),
      listArchive: (query) => api.invoke('archive:list', { query }),
      restoreArchived: (ids) => api.invoke('archive:restore', { ids }),
      dismissToast: (id) => api.invoke('toast:dismiss', { id }),
      createSuggestedFolder: (spaceId, site) => api.invoke('folder:fromSuggestion', { spaceId, site }),
      importGoogleForTab: (tabId, browser, toastId) => api.invoke('googleImport:forTab', { tabId, browser, toastId }).then(() => {}),
      back: () => api.invoke('tab:back', {}),
      forward: () => api.invoke('tab:forward', {}),
      reload: () => api.invoke('tab:reload', {}),
      stop: () => api.invoke('tab:stop', {}),
      openSiteInfo: () => api.invoke('siteinfo:open'),
      openExtensionsMenu: (anchor) => api.invoke('extensions:openMenu', { anchor }),
      activateExtension: (id, anchor) => api.invoke('extensions:activate', { id, anchor }),
      setSidebarWidth: (width) => api.invoke('layout:setSidebar', { width }),
      windowControl: (action) => api.invoke('window:control', { action }),
      openSettings: () => api.invoke('settings:open'),
      openDownloads: () => api.invoke('command:run', { id: 'downloads.open' }),
      openClipping: (id) => api.invoke('clip:open', { id }),
      refreshClipping: (id) => api.invoke('clip:refresh', { id }),
      removeClipping: (id) => api.invoke('clip:remove', { id }),
      holdOpen: (reason, on) => void api.invoke('edge:hold', { side: tabsSide(), reason, on }),
      popupMenu: (items) => api.invoke('menu:popup', { items }),
      saveReadLater: (tabId) => api.invoke('readLater:save', { tabId }),
    }),
    [],
  )
}
