import { createContext, useContext } from 'react'
import type { BrowserSnapshot, Folder, TabView } from '../../../../shared/model'
import type { ExtensionInfo } from '../../../../shared/extensions'
import type { SidebarActions } from './actions'
import type { DropTarget } from './dnd'

export interface MenuItem {
  label: string
  onSelect: () => void
  /** Flyout items (e.g. Move to Space). */
  submenu?: MenuItem[]
  danger?: boolean
  disabled?: boolean
  /** Dimmer text on the right (e.g. the resolved snooze time). */
  secondary?: string
}

export interface DragState {
  /** Tab id, or the folder id when `isFolder`. */
  tabId: string
  isFolder?: boolean
  hasChildren: boolean
  target: DropTarget | null
  label: string
  faviconUrl?: string
}

export type EditorMode = { kind: 'edit'; id: string } | { kind: 'create' }
/** Inline rename in progress. */
export type Editing = { kind: 'tab' | 'folder'; id: string } | null

export interface SidebarCtxValue {
  snapshot: BrowserSnapshot
  actions: SidebarActions
  /** Extensions of the active profile (pinned ones show under the header). */
  extensions: ExtensionInfo[]
  drag: DragState | null
  beginDrag: (e: React.PointerEvent, tab: TabView) => void
  beginFolderDrag: (e: React.PointerEvent, folder: Folder) => void
  /** Which tab/folder name is being edited inline. */
  editing: Editing
  setEditing: (e: Editing) => void
  /** Open the new-Space dialog or the Space editor. */
  openSpaceEditor: (mode: EditorMode) => void
  /** Create a folder in the active Space (optionally around tabs) and start renaming it. */
  newFolder: (tabIds?: string[]) => void
  openMenu: (e: React.MouseEvent, items: MenuItem[]) => void
  /** Open the snooze date & time popover for a tab, anchored near (x, y). */
  openSnoozePicker: (tabId: string, x: number, y: number) => void
}

export const SidebarCtx = createContext<SidebarCtxValue | null>(null)

export function useSidebar(): SidebarCtxValue {
  const v = useContext(SidebarCtx)
  if (!v) throw new Error('useSidebar outside <Sidebar>')
  return v
}
