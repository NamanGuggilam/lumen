import type { OutlineItem, RecentPage } from '../../../../shared/sidebarExtras'
import type { CommandId } from '../../../../shared/commands'
import type { MenuSpec } from '../../../../shared/ipc'
import type { ArchivedTab, ID, Space } from '../../../../shared/model'
import type { Profile } from '../../../../shared/profiles'

type Maybe<T> = T | Promise<T>

/** A snoozed tab as listed in the Archive popover (`snoozed:list`). */
export interface SnoozedItem {
  id: ID
  title: string
  url: string
  faviconUrl?: string
  spaceId: ID
  snoozedUntil: number
}

/** Where a tab lands. `index` is the final position among the destination siblings
 *  (the Locked grid, the top level, or one parent's subpages) after the tab was removed from its source. */
export interface MoveTabTarget {
  /** Present only when moving to another Space. */
  spaceId?: ID
  /** null = top level. Must be null for locked tabs. A non-null parent is always a top-level, unlocked tab. */
  parentId?: ID | null
  /** null = not in a folder; an id = into that folder (top-level, unlocked tabs only). */
  folderId?: ID | null
  /** true = into the Locked grid. */
  pinned?: boolean
  index: number
}

export type SpacePatch = Partial<Pick<Space, 'name' | 'color' | 'private'>> & {
  /** `lucide:<name>`. Empty string clears the icon (Automatic). */
  icon?: string
}

export interface CreateSpaceInput {
  name: string
  color: string
  icon?: string
  /** "Private — nothing saved after you quit". */
  private?: boolean
  /** Profile (session) the Space uses; default Personal. Ignored for private Spaces. */
  profileId?: ID
}

export type WindowAction = 'minimize' | 'maximize' | 'close'

/** Intents emitted by the sidebar. The integrator maps these to IPC. */
export interface SidebarActions {
  activateTab(id: ID): Maybe<void>
  /** Done: archive (restorable from the Archive). Locked tabs are never Done'd. */
  doneTab(id: ID): Maybe<void>
  /** "Close without archiving": discard. */
  closeTab(id: ID): Maybe<void>
  /** Opens the new-tab palette. */
  newTab(): Maybe<void>
  moveTab(id: ID, target: MoveTabTarget): Maybe<void>
  /** Favorites (Arc-style tiles). `tabId`: the tab becomes the favorite's tab; `index`: tile position. */
  addFavorite(input: { tabId?: ID; url?: string; index?: number }): Maybe<void>
  removeFavorite(id: ID): Maybe<void>
  moveFavorite(id: ID, index: number): Maybe<void>
  /** Focus the favorite's tab (it moves into this Space) or open its home URL. */
  openFavorite(id: ID): Maybe<void>
  /** "Back to <domain>". */
  resetFavorite(id: ID): Maybe<void>
  /** Play / pause what a favorite's tab is playing. */
  toggleFavoriteMedia(id: ID): Maybe<void>
  /** Live clippings in the tab bar (optional: absent in the design gallery's mocks). */
  openClipping?(id: string): Maybe<void>
  refreshClipping?(id: string): Maybe<void>
  removeClipping?(id: string): Maybe<void>
  // Sidebar extras (optional: absent in the design gallery's mocks).
  pageOutline?(): Promise<OutlineItem[]>
  jumpToHeading?(index: number): Maybe<void>
  controlNowPlaying?(action: 'toggle' | 'next' | 'previous' | 'reveal'): Maybe<void>
  recentPages?(): Promise<RecentPage[]>
  openUrl?(url: string): Maybe<void>
  /** Put a Favorite's tab in split view beside the current tab. */
  splitFavorite(id: ID): Maybe<void>
  /** URL pill: open the ⌘L address bar for the current tab. */
  openUrlBar(): Maybe<void>
  /** Any menu command (the address pill's Translate button). */
  runCommand?(id: CommandId): Maybe<void>
  /** The ⋯ by the address: the page tools card under it. */
  openPageTools?(anchor: { x: number; y: number; width: number; height: number }): Maybe<void>
  /** Move to the Locked grid (end). */
  lockTab(id: ID): Maybe<void>
  unlockTab(id: ID): Maybe<void>
  returnHome(id: ID): Maybe<void>
  toggleMute(id: ID): Maybe<void>
  /** Open a copy of the tab next to it. */
  duplicateTab(id: ID): Maybe<void>
  /** `null` clears the custom title (falls back to the page title). */
  renameTab(id: ID, title: string | null): Maybe<void>
  /** Make a subpage of the previous top-level sibling. */
  indentTab(id: ID): Maybe<void>
  /** Move a subpage out to the top level, right after its parent. */
  outdentTab(id: ID): Maybe<void>
  setCollapsed(id: ID, collapsed: boolean): Maybe<void>
  /** Move to the end of another Space (unlocked, top level). */
  moveToSpace(id: ID, spaceId: ID): Maybe<void>
  /** Hide the tab until `until` (epoch ms); it comes back at the top of its Space. Not for locked tabs. */
  snoozeTab(id: ID, until: number): Maybe<void>
  /** Wake a snoozed tab now (it returns to the top of its Space). */
  unsnoozeTab(id: ID): Maybe<void>
  /** Snoozed tabs, soonest wake first. */
  listSnoozed(): Promise<SnoozedItem[]>

  /** New folder in the active Space (optionally holding `tabIds`); resolves to its id (null if main refused). */
  createFolder(input?: { name?: string; tabIds?: ID[]; index?: number; group?: boolean; color?: string }): Promise<ID | null>
  /** Colour a folder or tab group; `group: false` saves a group as a folder. */
  setFolderStyle(id: ID, style: { color?: string | null; group?: boolean }): Maybe<void>
  renameFolder(id: ID, name: string): Maybe<void>
  /** Smart folder: the sites whose pages it collects (empty = a plain folder). */
  setFolderRules(id: ID, rules: string[]): Maybe<void>
  setFolderCollapsed(id: ID, collapsed: boolean): Maybe<void>
  /** `closeTabs`: archive its tabs too; otherwise they stay, out of the folder. */
  deleteFolder(id: ID, closeTabs?: boolean): Maybe<void>
  /** `index` = final position among the top-level items (tabs and folders). `spaceId` moves it to another Space. */
  moveFolder(id: ID, target: { spaceId?: ID; index: number }): Maybe<void>

  activateSpace(id: ID): Maybe<void>
  /** A swipe toward this Space started: main readies its active tab's page (optional; mocks may omit it). */
  prewarmSpace?(id: ID): Maybe<void>
  createSpace(input: CreateSpaceInput): Maybe<void>
  updateSpace(id: ID, patch: SpacePatch): Maybe<void>
  /** Point a Space at another profile; its tabs reload in that profile's session. */
  setSpaceProfile(id: ID, profileId: ID): Maybe<void>
  deleteSpace(id: ID): Maybe<void>
  /** Undo a Space delete (the toast's Undo). */
  restoreSpace(id: ID): Maybe<void>
  /** Undo removing a right-panel site (the toast's Undo). */
  restorePanel(id: ID): Maybe<void>
  /** Quick Search: enter / leave the temporary Space. */
  toggleQuickSearch(): Maybe<void>
  /** New profile for the new-Space dialog's "New profile…" choice. */
  createProfile(name: string): Promise<Profile>
  reorderSpaces(ids: ID[]): Maybe<void>
  /** Switch to the Inbox Space. */
  openInbox(): Maybe<void>
  /** Incognito switch for an existing Space: in-memory session, nothing saved; off returns it to its profile. Tabs reload. */
  setSpacePrivate(id: ID, on: boolean): Maybe<void>
  /** Pin / unpin an extension in a Space's header (the profile's limit applies); resolves to main's verdict. */
  pinExtensionToSpace(extensionId: string, spaceId: ID, pinned: boolean): Maybe<void>
  /** Top bar: the same as ⌘S (docked / auto-hide). */
  toggleSidebar(): Maybe<void>
  /** Top bar: the ⌘T palette (search and new tab). */
  openPalette(): Maybe<void>
  /** Footer: open Settings at a category (e.g. 'shortcuts'). */
  openSettingsSection(section: string): Maybe<void>

  /** Recent archived tabs (newest first), optionally filtered by title/url. */
  listArchive(query?: string): Promise<ArchivedTab[]>
  restoreArchived(ids: ID[]): Maybe<void>
  dismissToast(id: string): Maybe<void>
  /** Google block-page card: import sign-in from Vivaldi/Chrome into the tab's profile, then load its destination. */
  importGoogleForTab(tabId: ID, browser: 'vivaldi' | 'chrome', toastId: string): Maybe<void>
  /** "Create folder" on a folder suggestion toast. */
  createSuggestedFolder(spaceId: ID, site: string): Maybe<void>

  back(): Maybe<void>
  forward(): Maybe<void>
  reload(): Maybe<void>
  stop(): Maybe<void>
  /** Site-info popover (blocked count, per-site ad blocking) for the active tab. */
  openSiteInfo(): Maybe<void>
  /** Extensions popover under the header icon (`anchor` is the icon's rect in this view). */
  openExtensionsMenu(anchor: { x: number; y: number; width: number; height: number }): Maybe<void>
  /** Run a pinned extension's action (popup or click), anchored under its icon. */
  activateExtension(id: string, anchor: { x: number; y: number; width: number; height: number }): Maybe<void>

  setSidebarWidth(width: number): Maybe<void>
  windowControl(action: WindowAction): Maybe<void>

  /** Split view (active Space). */
  openInSplit(id: ID): Maybe<void>
  swapSplit(): Maybe<void>
  closeSplit(): Maybe<void>
  /** A tab drag is over the page area (window-relative px); null when it comes back over the sidebar or ends. rAF-throttled. */
  dragOverPage(p: { tabId: ID; x: number; y: number } | null): void
  /** A tab drag was released over the page area. Main decides if it is a left/right edge split. */
  dropOnPage(p: { tabId: ID; x: number; y: number }): Maybe<void>

  /** Edge-hold: the floating sidebar must not auto-hide while any `reason` is on. */
  /** ⌘, / gear: open (or focus) lumen://settings. */
  openSettings(): Maybe<void>
  /** Click on the downloads indicator: open (or focus) lumen://downloads. */
  openDownloads(): Maybe<void>
  holdOpen(reason: string, on: boolean): void
  /** Save a tab's page to Read Later (right panel). */
  saveReadLater(tabId: ID): Maybe<void>
  /** Native context menu at the pointer; resolves with the picked item's path or null. */
  popupMenu(items: MenuSpec[]): Promise<number[] | null>
}
