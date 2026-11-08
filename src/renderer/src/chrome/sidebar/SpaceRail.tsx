import { useCallback, useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Space } from '../../../../shared/model'
import { IconInbox, IconPlus } from '../../icons'
import { useSidebar, type MenuItem } from './context'
import { DRAG_THRESHOLD } from './dnd'
import { inboxSpace, moveId, normalSpaces } from './model'
import { SpaceGlyph } from './spaceIcons'
import { DEFAULT_SHORTCUTS } from '../../../../shared/commands'
import { formatAccelerator } from '../../settings/shortcuts'

export type RailStyle = 'circle' | 'icon'

/** SigmaOS-style hover label: a pill beside the rail button, pointing at it, with optional shortcut key chips. */
export function RailTip({ label, keys }: { label: string; keys?: string[] }) {
  return (
    <span className="sb-tip" aria-hidden="true">
      <span className="sb-tip-label">{label}</span>
      {keys?.map((k, i) => (
        <kbd key={i} className="sb-tip-kbd">
          {k}
        </kbd>
      ))}
    </span>
  )
}

/**
 * One Space in the rail. 'icon' (default, SigmaOS-style): the Space's monochrome Lucide line glyph (guessed from its
 * name when it has none); the active one sits on a rounded square tinted with the Space colour. 'circle': a filled dot
 * in the Space colour. Presentational.
 */
export function RailSpace({
  space,
  active,
  style,
  className = '',
  ...rest
}: {
  space: Pick<Space, 'id' | 'name' | 'color' | 'icon' | 'private'>
  active?: boolean
  style: RailStyle
  className?: string
} & Omit<HTMLAttributes<HTMLButtonElement>, 'style'>) {
  const label = space.private ? space.name + ' (private)' : space.name
  let face: ReactNode
  if (style === 'circle') face = <span className="sb-rail-dot" />
  else face = <SpaceGlyph space={space} />
  return (
    <button
      role="tab"
      aria-selected={!!active}
      aria-label={label}
      data-space-id={space.id}
      data-testid="rail-space"
      data-style={style}
      className={'sb-rail-btn' + (active ? ' active' : '') + (className ? ' ' + className : '')}
      style={{ '--dot': space.color } as CSSProperties}
      {...rest}
    >
      {face}
      <RailTip label={label} />
    </button>
  )
}

/** Rail button for the special Spaces and Settings (icon + optional count badge). */
export function RailIconButton({
  icon,
  tip,
  active,
  count,
  className = '',
  children,
  ...rest
}: { icon: ReactNode; tip: string; active?: boolean; count?: number; children?: ReactNode } & HTMLAttributes<HTMLButtonElement>) {
  return (
    <button aria-label={tip} className={'sb-rail-btn sb-rail-icon' + (active ? ' active' : '') + (className ? ' ' + className : '')} {...rest}>
      {icon}
      <RailTip label={tip} />
      {count !== undefined && count > 0 && <span className="sb-rail-badge tnum">{count}</span>}
      {children}
    </button>
  )
}

/** Far-left column: the Spaces (colour circles or glyphs), "+" right below them, then the Inbox. */
export function SpaceRail() {
  const { snapshot, actions, drag, openMenu, openSpaceEditor, railPeek } = useSidebar()
  const { spaces, activeSpaceId, settings } = snapshot
  const style = settings.sidebar.spaceIconStyle ?? 'icon'
  const list = normalSpaces(spaces)
  const inbox = inboxSpace(spaces)
  const inboxCount = inbox ? snapshot.tabs.filter((t) => t.spaceId === inbox.id && t.snoozedUntil === undefined).length : 0
  const overDrop = drag?.target?.zone === 'space' ? drag.target.spaceId : null

  const stackRef = useRef<HTMLDivElement>(null)
  const [reorder, setReorder] = useState<{ id: string; at: number } | null>(null)
  const latest = useRef({ list, actions })
  latest.current = { list, actions }
  const holding = !!reorder
  useEffect(() => {
    if (!holding) return
    latest.current.actions.holdOpen('drag', true)
    return () => latest.current.actions.holdOpen('drag', false)
  }, [holding])

  /** Press on a circle: a drag past the threshold reorders (space:reorder); a plain click is left to onClick. */
  const onPointerDown = useCallback((e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || !e.isPrimary) return
    const start = { x: e.clientX, y: e.clientY }
    let active = false
    let at = -1
    const slot = (y: number) => {
      const btns = [...(stackRef.current?.querySelectorAll<HTMLElement>('[data-space-id]') ?? [])]
      let i = btns.findIndex((b) => {
        const r = b.getBoundingClientRect()
        return y < r.top + r.height / 2
      })
      if (i < 0) i = btns.length
      return i
    }
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD) return
        active = true
        document.body.classList.add('sb-dragging')
      }
      at = slot(ev.clientY)
      setReorder({ id, at })
    }
    const done = (commit: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      if (!active) return
      document.body.classList.remove('sb-dragging')
      const swallow = (ev: Event) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
      setReorder(null)
      if (!commit || at < 0) return
      const { list: cur, actions: act } = latest.current
      const ids = cur.map((s) => s.id)
      const from = ids.indexOf(id)
      const to = at > from ? at - 1 : at
      if (from < 0 || to === from) return
      void act.reorderSpaces(moveId(ids, id, to - from))
    }
    const up = () => done(true)
    const cancel = () => done(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }, [])

  const spaceMenu = (s: Space): MenuItem[] => [
    { label: 'Edit Space…', onSelect: () => openSpaceEditor({ kind: 'edit', id: s.id }) },
    { label: 'Delete Space', danger: true, disabled: list.length <= 1, onSelect: () => actions.deleteSpace(s.id) },
  ]

  return (
    <nav className="sb-rail" aria-label="Spaces" data-testid="space-rail">
      <div className="sb-rail-top" />
      <div className="sb-rail-stack no-drag" role="tablist" aria-orientation="vertical" ref={stackRef}>
        {/* Active square while a two-finger swipe is in flight: positioned by SwipeTrack. */}
        <div className="sb-rail-ind" aria-hidden="true" data-testid="rail-indicator" />
        {list.map((s, i) => (
          <RailSpace
            key={s.id}
            space={s}
            style={style}
            active={s.id === activeSpaceId}
            data-dnd-space={s.id}
            className={
              (overDrop === s.id ? 'drop-over' : '') +
              (reorder?.id === s.id ? ' dragging' : '') +
              (reorder && reorder.at === i && reorder.id !== s.id ? ' insert-before' : '') +
              (reorder && reorder.at === list.length && i === list.length - 1 ? ' insert-after' : '')
            }
            onClick={() => {
              railPeek?.end()
              void actions.activateSpace(s.id)
            }}
            onMouseMove={(e) => {
              // Hold ⌘ over a Space to peek at its tabs (Settings → Sidebars → Peek at a Space).
              if (e.metaKey && railPeek && railPeek.id !== s.id) railPeek.start(s.id)
              if (railPeek?.id) railPeek.hover(true)
            }}
            onMouseLeave={() => railPeek?.id && railPeek.hover(false)}
            onPointerDown={(e) => onPointerDown(e, s.id)}
            onContextMenu={(e) => openMenu(e, spaceMenu(s))}
          />
        ))}
        <button className="sb-rail-btn sb-rail-add" aria-label="New Space" data-testid="rail-add" onClick={() => openSpaceEditor({ kind: 'create' })}>
          <IconPlus />
          <RailTip label="New Space" keys={formatAccelerator(settings.shortcuts?.['space.new'] ?? DEFAULT_SHORTCUTS['space.new'], snapshot.platform)} />
        </button>
        {inbox && (
          <RailIconButton
            icon={<IconInbox />}
            tip="Inbox"
            count={inboxCount}
            active={activeSpaceId === inbox.id}
            className={overDrop === inbox.id ? 'drop-over' : ''}
            data-dnd-space={inbox.id}
            data-testid="rail-inbox"
            onClick={() => actions.openInbox()}
          />
        )}
      </div>
      <div className="sb-rail-fill" aria-hidden />
    </nav>
  )
}
