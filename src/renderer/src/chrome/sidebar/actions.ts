import type { ID, Space } from '../../../../shared/model'

type Maybe<T> = T | Promise<T>

/** Where a tab lands. `index` is the final position inside the destination container
 *  (pinned grid, loose list, or one folder) after the tab has been removed from its source. */
export interface MoveTabTarget {
  /** Present only when moving to another Space. */
  spaceId?: ID
  /** null = loose list. Must be null for pinned. */
  folderId?: ID | null
  pinned?: boolean
  index: number
}

export type SpacePatch = Partial<Pick<Space, 'name' | 'color'>> & {
  /** Emoji. Empty string clears the icon. */
  icon?: string
}

export type WindowAction = 'minimize' | 'maximize' | 'close'

/** Intents emitted by the sidebar. The integrator maps these to IPC. */
export interface SidebarActions {
  activateTab(id: ID): Maybe<void>
  closeTab(id: ID): Maybe<void>
  /** "Done": archive now (restorable from the Archive). */
  archiveTab(id: ID): Maybe<void>
  /** Opens the new-tab palette. */
  newTab(): Maybe<void>
  moveTab(id: ID, target: MoveTabTarget): Maybe<void>
  pinTab(id: ID): Maybe<void>
  unpinTab(id: ID): Maybe<void>
  returnHome(id: ID): Maybe<void>
  toggleMute(id: ID): Maybe<void>

  createFolder(spaceId: ID, tabIds?: ID[]): Maybe<void>
  renameFolder(id: ID, name: string): Maybe<void>
  toggleFolder(id: ID): Maybe<void>
  deleteFolder(id: ID): Maybe<void>

  activateSpace(id: ID): Maybe<void>
  createSpace(input: { name: string; color: string; icon?: string }): Maybe<void>
  updateSpace(id: ID, patch: SpacePatch): Maybe<void>
  deleteSpace(id: ID): Maybe<void>
  reorderSpaces(ids: ID[]): Maybe<void>

  restoreArchived(ids: ID[]): Maybe<void>
  dismissToast(id: string): Maybe<void>

  back(): Maybe<void>
  forward(): Maybe<void>
  reload(): Maybe<void>
  stop(): Maybe<void>

  setSidebarWidth(width: number): Maybe<void>
  windowControl(action: WindowAction): Maybe<void>
}
