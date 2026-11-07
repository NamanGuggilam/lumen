import { createContext, useContext } from 'react'
import type { BrowserSnapshot, TabView } from '../../../../shared/model'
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
  tabId: string
  hasChildren: boolean
  target: DropTarget | null
  label: string
  faviconUrl?: string
}

export interface SidebarCtxValue {
  snapshot: BrowserSnapshot
  actions: SidebarActions
  /** Extensions of the active profile (pinned ones show under the header). */
  extensions: ExtensionInfo[]
  drag: DragState | null
  beginDrag: (e: React.PointerEvent, tab: TabView) => void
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
