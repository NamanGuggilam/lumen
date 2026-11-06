import { createContext, useContext } from 'react'
import type { BrowserSnapshot, TabView } from '../../../../shared/model'
import type { SidebarActions } from './actions'
import type { DropTarget } from './dnd'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

export interface DragState {
  tabId: string
  target: DropTarget | null
  label: string
  faviconUrl?: string
}

export interface SidebarCtxValue {
  snapshot: BrowserSnapshot
  actions: SidebarActions
  drag: DragState | null
  beginDrag: (e: React.PointerEvent, tab: TabView) => void
  openMenu: (e: React.MouseEvent, items: MenuItem[]) => void
}

export const SidebarCtx = createContext<SidebarCtxValue | null>(null)

export function useSidebar(): SidebarCtxValue {
  const v = useContext(SidebarCtx)
  if (!v) throw new Error('useSidebar outside <Sidebar>')
  return v
}
