import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { homeDomain, type FavoriteView } from '../../../../shared/favorites'
import { IconPlus, IconUndo, IconVolume } from '../../icons'
import { useSidebar, type MenuItem } from './context'
import { DRAG_THRESHOLD, inRect, type Rect } from './dnd'
import { favoriteSlot, finalIndex } from './favoritesDnd'
import './favorites.css'
import { faviconFor } from './model'
import { Favicon } from './parts'

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

/** One square favicon tile. Presentational (the gallery renders it directly). */
export function FavoriteTile({
  fav,
  active,
  className = '',
  onBack,
  children,
  ...rest
}: {
  fav: Pick<FavoriteView, 'id' | 'title' | 'url' | 'faviconUrl' | 'away' | 'audible' | 'tabId'>
  active?: boolean
  className?: string
  onBack?: () => void
  children?: ReactNode
} & React.HTMLAttributes<HTMLDivElement>) {
  const label = fav.away ? `${fav.title} (away from ${homeDomain(fav.url)})` : fav.title
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={!!active}
      data-tip={label}
      data-fav-id={fav.id}
      data-dnd-fav={fav.id}
      data-testid="fav-tile"
      data-away={fav.away ? 'true' : undefined}
      data-awake={fav.tabId ? 'true' : undefined}
      className={'sb-fav' + (active ? ' active' : '') + (fav.tabId ? ' awake' : '') + (className ? ' ' + className : '')}
      {...rest}
    >
      <Favicon url={faviconFor(fav)} />
      {fav.audible && (
        <span className="sb-fav-audio" aria-hidden>
          <IconVolume />
        </span>
      )}
      {fav.away && onBack && (
        <button
          type="button"
          className="sb-fav-back"
          aria-label={`Back to ${homeDomain(fav.url)}`}
          title={`Back to ${homeDomain(fav.url)}`}
          data-testid="fav-back"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onBack()
          }}
        >
          <IconUndo />
        </button>
      )}
      {children}
    </div>
  )
}

/**
 * The Favorites grid at the top of the tab column: square tiles (no titles; the title is the hover tooltip),
 * as many per row as the column fits (3 at the default width). Click focuses the favorite's tab or opens it;
 * drag to reorder; drag out of the grid to remove; tabs dragged in from the list are added
 * (`data-dnd-favs` is the drop zone `drag.ts` hit-tests). Shared by every Space of the profile.
 */
export function FavoritesGrid() {
  const { snapshot, actions, drag, openMenu } = useSidebar()
  const favs = snapshot.favorites ?? []
  const gridRef = useRef<HTMLDivElement>(null)
  const [moving, setMoving] = useState<{ id: string; slot: number; out: boolean } | null>(null)
  const latest = useRef({ favs, actions })
  latest.current = { favs, actions }
  const holding = !!moving
  useEffect(() => {
    if (!holding) return
    latest.current.actions.holdOpen('drag', true)
    return () => latest.current.actions.holdOpen('drag', false)
  }, [holding])

  const onPointerDown = useCallback((e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || !e.isPrimary || (e.target as HTMLElement).closest('.sb-fav-back')) return
    const start = { x: e.clientX, y: e.clientY }
    const tile = e.currentTarget as HTMLElement
    let active = false
    let slot = -1
    let out = false
    let rects: Rect[] = [] // measured before the dragged tile starts moving
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD) return
        active = true
        rects = [...(gridRef.current?.querySelectorAll<HTMLElement>('[data-dnd-fav]') ?? [])].map(rectOf)
        document.body.classList.add('sb-dragging')
      }
      tile.style.transform = `translate(${ev.clientX - start.x}px, ${ev.clientY - start.y}px)`
      const grid = gridRef.current
      const p = { x: ev.clientX, y: ev.clientY }
      const inside = !!grid && inRect(p, rectOf(grid))
      const root = grid?.closest('.sb-root')
      const inSidebar = !!root && inRect(p, rectOf(root))
      out = !inside && inSidebar // left the grid but still over the sidebar: dropping removes it
      slot = favoriteSlot(p, rects)
      setMoving({ id, slot, out })
    }
    const done = (commit: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      tile.style.transform = ''
      if (!active) return
      document.body.classList.remove('sb-dragging')
      const swallow = (ev: Event) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
      setMoving(null)
      if (!commit) return
      const { favs: cur, actions: act } = latest.current
      if (out) return void act.removeFavorite(id)
      const from = cur.findIndex((f) => f.id === id)
      if (from < 0 || slot < 0) return
      const to = finalIndex(from, slot)
      if (to !== from) void act.moveFavorite(id, to)
    }
    const up = () => done(true)
    const cancel = () => done(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }, [])

  const dropping = drag && !drag.isFolder && drag.target?.zone === 'favorites' ? drag.target.index : null
  const tabDragging = !!drag && !drag.isFolder
  if (favs.length === 0 && !tabDragging) return null

  const menu = (f: FavoriteView): MenuItem[] => [
    { label: `Back to ${homeDomain(f.url)}`, disabled: !f.away, onSelect: () => actions.resetFavorite(f.id) },
    { label: 'Remove from Favorites', danger: true, onSelect: () => actions.removeFavorite(f.id) },
  ]

  return (
    <div className="sb-favs-wrap no-drag">
      {favs.length === 0 ? (
        <div className={'sb-favs-empty' + (dropping !== null ? ' drop-over' : '')} data-dnd-favs data-testid="favorites-drop">
          <IconPlus />
          <span>Drop a tab to add a favorite</span>
        </div>
      ) : (
        <div
          ref={gridRef}
          className={'sb-favs' + (dropping !== null ? ' drop-over' : '') + (moving?.out ? ' removing' : '')}
          role="group"
          aria-label="Favorites"
          data-dnd-favs
          data-testid="favorites"
        >
          {favs.map((f, i) => (
            <FavoriteTile
              key={f.id}
              fav={f}
              active={!!f.tabId && f.tabId === snapshot.activeTabId}
              className={
                (moving?.id === f.id ? 'dragging' + (moving.out ? ' will-remove' : '') : '') +
                (moving && moving.id !== f.id && !moving.out && moving.slot === i ? ' insert-before' : '') +
                (moving && !moving.out && moving.slot === favs.length && i === favs.length - 1 ? ' insert-after' : '') +
                (dropping === i ? ' insert-before' : '') +
                (dropping === favs.length && i === favs.length - 1 ? ' insert-after' : '')
              }
              onClick={() => void actions.openFavorite(f.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  void actions.openFavorite(f.id)
                }
              }}
              onPointerDown={(e) => onPointerDown(e, f.id)}
              onContextMenu={(e) => openMenu(e, menu(f))}
              onBack={() => void actions.resetFavorite(f.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
