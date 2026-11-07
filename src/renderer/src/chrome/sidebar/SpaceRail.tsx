import { useCallback, useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Space } from '../../../../shared/model'
import { DEFAULT_SHORTCUTS } from '../../../../shared/commands'
import { IconInbox, IconPlus, IconSearch, IconSettings } from '../../icons'
import { formatAcceleratorText } from '../../settings/shortcuts'
import { useSidebar, type MenuItem } from './context'
import { DRAG_THRESHOLD } from './dnd'
import { inboxSpace, moveId, normalSpaces, quickSpace } from './model'

/** One Space in the rail: a filled colour circle (or the emoji in 'emoji' style). Presentational. */
export function RailCircle({
  space,
  active,
  style,
  className = '',
  ...rest
}: {
  space: Pick<Space, 'id' | 'name' | 'color' | 'icon' | 'private'>
  active?: boolean
  style: 'circle' | 'emoji'
  className?: string
} & Omit<HTMLAttributes<HTMLButtonElement>, 'style'>) {
  const emoji = style === 'emoji' && !!space.icon
  const label = space.private ? space.name + ' (private)' : space.name
  return (
    <button
      role="tab"
      aria-selected={!!active}
      aria-label={label}
      data-tip={label}
      data-space-id={space.id}
      data-testid="rail-space"
      className={'sb-rail-btn' + (active ? ' active' : '') + (className ? ' ' + className : '')}
      style={{ '--dot': space.color } as CSSProperties}
      {...rest}
    >
      {emoji ? <span className="sb-rail-emoji">{space.icon}</span> : <span className="sb-rail-dot" />}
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
    <button aria-label={tip} data-tip={tip} className={'sb-rail-btn sb-rail-icon' + (active ? ' active' : '') + (className ? ' ' + className : '')} {...rest}>
      {icon}
      {count !== undefined && count > 0 && <span className="sb-rail-badge tnum">{count}</span>}
      {children}
    </button>
  )
}

/** Far-left column: Space circles, "+", then Quick Search, Inbox and Settings pinned at the bottom. */
export function SpaceRail() {
  const { snapshot, actions, drag, openMenu, openSpaceEditor } = useSidebar()
  const { spaces, activeSpaceId, settings, platform } = snapshot
  const style = settings.sidebar.spaceIconStyle ?? 'circle'
  const list = normalSpaces(spaces)
  const inbox = inboxSpace(spaces)
  const quick = quickSpace(spaces)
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

  const quickHint = formatAcceleratorText(settings.shortcuts?.['space.quickSearch'] ?? DEFAULT_SHORTCUTS['space.quickSearch'], platform)
  const settingsHint = formatAcceleratorText(settings.shortcuts?.['settings.open'] ?? DEFAULT_SHORTCUTS['settings.open'], platform)

  return (
    <nav className="sb-rail" aria-label="Spaces" data-testid="space-rail">
      <div className="sb-rail-top" />
      <div className="sb-rail-stack no-drag" role="tablist" aria-orientation="vertical" ref={stackRef}>
        {list.map((s, i) => (
          <RailCircle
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
            onClick={() => actions.activateSpace(s.id)}
            onPointerDown={(e) => onPointerDown(e, s.id)}
            onContextMenu={(e) => openMenu(e, spaceMenu(s))}
          />
        ))}
        <button className="sb-rail-btn sb-rail-add" aria-label="New Space" data-tip="New Space" data-testid="rail-add" onClick={() => openSpaceEditor({ kind: 'create' })}>
          <IconPlus />
        </button>
      </div>
      <div className="sb-rail-fill" />
      <div className="sb-rail-bottom no-drag">
        <RailIconButton
          icon={<IconSearch />}
          tip={`Quick Search  ${quickHint}`}
          active={!!quick && activeSpaceId === quick.id}
          data-testid="rail-quick"
          onClick={() => actions.toggleQuickSearch()}
        />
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
        <RailIconButton icon={<IconSettings />} tip={`Settings  ${settingsHint}`} data-testid="rail-settings" onClick={() => actions.openSettings()} />
      </div>
    </nav>
  )
}
