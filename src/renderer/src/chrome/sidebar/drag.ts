import { useCallback, useEffect, useRef, useState } from 'react'
import type { BrowserSnapshot, TabView } from '../../../../shared/model'
import type { SidebarActions } from './actions'
import type { DragState } from './context'
import {
  DRAG_THRESHOLD,
  EDGE_SCROLL_STEP,
  EDGE_SCROLL_ZONE,
  inRect,
  lockedDropTarget,
  treeDropTarget,
  resolveMove,
  type DropTarget,
  type TreeRowGeom,
  type Point,
  type Rect,
  type TileGeom,
} from './dnd'
import { tabLabel } from './model'

const toRect = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

/** Read geometry from data-dnd-* attributes and run the pure drop math. */
function hitTest(root: HTMLElement, p: Point, drag: { id: string; hasChildren: boolean }): DropTarget | null {
  for (const el of root.querySelectorAll<HTMLElement>('[data-dnd-space]')) {
    if (inRect(p, toRect(el))) return { zone: 'space', spaceId: el.dataset.dndSpace! }
  }
  const grid = root.querySelector<HTMLElement>('[data-dnd-grid]')
  if (grid && inRect(p, toRect(grid))) {
    const tiles: TileGeom[] = [...grid.querySelectorAll<HTMLElement>('[data-dnd-tile]')].map((el, i) => ({
      id: el.dataset.dndTile!,
      index: i,
      rect: toRect(el),
    }))
    return lockedDropTarget(p, tiles)
  }
  const list = root.querySelector<HTMLElement>('[data-dnd-list]')
  if (list && inRect(p, toRect(list))) {
    const rows: TreeRowGeom[] = [...list.querySelectorAll<HTMLElement>('[data-dnd-row]')].map((el) => ({
      id: el.dataset.dndRow!,
      rect: toRect(el),
      parentId: el.dataset.parentId || null,
      index: Number(el.dataset.index ?? 0),
      parentIndex: el.dataset.parentIndex ? Number(el.dataset.parentIndex) : undefined,
      hasChildren: el.dataset.hasChildren === 'true',
      collapsed: el.dataset.collapsed === 'true',
      childCount: Number(el.dataset.count ?? 0),
      lastChildId: el.dataset.lastChild || null,
    }))
    return treeDropTarget(p, rows, Number(list.dataset.topCount ?? 0), drag)
  }
  return null
}

/** Pointer-based drag and drop (works the same in Electron as in any Chromium). */
export function useTabDrag(
  rootRef: React.RefObject<HTMLElement | null>,
  ghostRef: React.RefObject<HTMLDivElement | null>,
  snapshot: BrowserSnapshot,
  actions: SidebarActions,
) {
  const [state, setState] = useState<DragState | null>(null)
  const latest = useRef({ snapshot, actions })
  latest.current = { snapshot, actions }
  const cleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  const begin = useCallback(
    (e: React.PointerEvent, tab: TabView) => {
      if (e.button !== 0 || !e.isPrimary) return
      if ((e.target as HTMLElement).closest('button,input')) return
      const start = { x: e.clientX, y: e.clientY }
      const p = { ...start }
      let active = false
      let frame = 0
      let target: DropTarget | null = null
      let overPage = false
      const outside = (root: HTMLElement) => !inRect(p, toRect(root))
      const hasChildren = latest.current.snapshot.tabs.some((t) => t.parentId === tab.id)

      const place = () => {
        if (ghostRef.current) ghostRef.current.style.transform = `translate(${p.x + 12}px, ${p.y + 12}px)`
      }
      const update = () => {
        frame = 0
        const root = rootRef.current
        if (!root) return
        place()
        const out = outside(root)
        if (out) {
          overPage = true
          latest.current.actions.dragOverPage({ tabId: tab.id, x: p.x, y: p.y })
        } else if (overPage) {
          overPage = false
          latest.current.actions.dragOverPage(null)
        }
        const t = out ? null : hitTest(root, p, { id: tab.id, hasChildren })
        if (JSON.stringify(t) !== JSON.stringify(target)) {
          target = t
          setState((s) => (s ? { ...s, target: t } : s))
        }
        const list = root.querySelector<HTMLElement>('[data-dnd-list]')
        if (list && t?.zone === 'tree') {
          const r = list.getBoundingClientRect()
          const dir = p.y < r.top + EDGE_SCROLL_ZONE ? -1 : p.y > r.bottom - EDGE_SCROLL_ZONE ? 1 : 0
          if (dir) {
            list.scrollTop += dir * EDGE_SCROLL_STEP
            frame = requestAnimationFrame(update)
          }
        }
      }
      const onMove = (ev: PointerEvent) => {
        p.x = ev.clientX
        p.y = ev.clientY
        if (!active) {
          if (Math.hypot(p.x - start.x, p.y - start.y) < DRAG_THRESHOLD) return
          active = true
          document.body.classList.add('sb-dragging')
          setState({ tabId: tab.id, hasChildren, target: null, label: tabLabel(tab), faviconUrl: tab.faviconUrl })
        }
        if (!frame) frame = requestAnimationFrame(update)
      }
      const finish = (commit: boolean) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('keydown', onKey, true)
        cancelAnimationFrame(frame)
        cleanup.current = null
        if (!active) return
        document.body.classList.remove('sb-dragging')
        const swallow = (ev: Event) => {
          ev.stopPropagation()
          ev.preventDefault()
        }
        window.addEventListener('click', swallow, true)
        setTimeout(() => window.removeEventListener('click', swallow, true), 0)
        setState(null)
        const root = rootRef.current
        const dropped = commit && !!root && outside(root)
        if (overPage) latest.current.actions.dragOverPage(null)
        if (dropped) {
          void latest.current.actions.dropOnPage({ tabId: tab.id, x: p.x, y: p.y })
        } else if (commit && target) {
          const { snapshot: snap, actions: act } = latest.current
          const params = resolveMove(snap.tabs.filter((t) => t.snoozedUntil === undefined), tab.id, target)
          if (params) void act.moveTab(tab.id, params)
        }
      }
      const onUp = () => finish(true)
      const onCancel = () => finish(false)
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.stopPropagation()
          finish(false)
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('keydown', onKey, true)
      cleanup.current = () => finish(false)
    },
    [rootRef, ghostRef],
  )

  return { state, begin }
}
