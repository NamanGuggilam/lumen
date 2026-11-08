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

/** The Space dialogs: create, edit (name · colour · icon · profile), or the settings popover opened by the gear. */
export type EditorMode = { kind: 'edit'; id: string } | { kind: 'create' } | { kind: 'settings'; id: string }
/** Inline rename in progress. */
export type Editing = { kind: 'tab' | 'folder' | 'folderRules'; id: string } | null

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
  /** Open the new-Space dialog, the Space editor or the Space settings popover. */
  openSpaceEditor: (mode: EditorMode) => void
  /** Create a folder in the active Space (optionally around tabs) and start renaming it. */
  newFolder: (tabIds?: string[]) => void
  openMenu: (e: React.MouseEvent, items: MenuItem[]) => void
  /** Open the snooze date & time popover for a tab, anchored near (x, y). */
  openSnoozePicker: (tabId: string, x: number, y: number) => void
  /**
   * Rail peek (hold ⌘ over a Space icon): show that Space's tabs over the column. `hover` reports the pointer
   * entering / leaving the rail icon or the peek itself; the peek ends shortly after it leaves both.
   */
  railPeek?: { id: string | null; start(id: string): void; hover(over: boolean): void; end(): void }
}

export const SidebarCtx = createContext<SidebarCtxValue | null>(null)

export function useSidebar(): SidebarCtxValue {
  const v = useContext(SidebarCtx)
  if (!v) throw new Error('useSidebar outside <Sidebar>')
  return v
}
