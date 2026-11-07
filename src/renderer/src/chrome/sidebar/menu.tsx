import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconChevron } from '../../icons'
import { SidebarCtx, type MenuItem } from './context'

/** Reports an open transient UI ("rename", "archive"…) so a floating sidebar doesn't auto-hide. Safe outside <Sidebar>. */
export function useHold(reason: string, on: boolean) {
  const ctx = useContext(SidebarCtx)
  const ref = useRef(ctx?.actions)
  ref.current = ctx?.actions
  useEffect(() => {
    if (!on) return
    ref.current?.holdOpen(reason, true)
    return () => ref.current?.holdOpen(reason, false)
  }, [reason, on])
}

/** Close on outside pointerdown / Escape. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [ref, onClose])
}

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [flip, setFlip] = useState(false)
  const [sub, setSub] = useState<number | null>(null)
  // In the floating sidebar the overlay view widens toward the page while a menu is open (main: MENU_ROOM_PX), so
  // submenus can open to the right. Pin the card's width first so the wider view doesn't stretch it.
  useLayoutEffect(() => {
    const card = ref.current?.closest<HTMLElement>('.sidebar-float')
    if (!card) return
    const fromRight = card.classList.contains('from-right')
    card.style.width = `${card.getBoundingClientRect().width}px`
    if (fromRight) card.style.left = 'auto'
    else card.style.right = 'auto'
    return () => {
      // Unpin after main has narrowed the view again.
      setTimeout(() => {
        if (card.querySelector('.sb-menu')) return // another menu opened meanwhile
        card.style.width = ''
        card.style.left = ''
        card.style.right = ''
      }, 250)
    }
  }, [])
  useHold('context-menu', true)
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r) {
      const px = Math.max(0, Math.min(x, window.innerWidth - r.width - 8))
      setPos({ x: px, y: Math.min(y, window.innerHeight - r.height - 8) })
    }
  }, [x, y])
  // Submenus open to the right; only when that would leave the window AND the left side has room do they flip.
  useLayoutEffect(() => {
    if (sub === null) return setFlip(false)
    const m = ref.current?.getBoundingClientRect()
    const sm = ref.current?.querySelector<HTMLElement>('.sb-submenu')?.getBoundingClientRect()
    if (!m || !sm) return
    setFlip(m.right + sm.width > window.innerWidth && m.left - sm.width >= 0)
  }, [sub])
  // The view may widen just after the menu opens: re-check on resize.
  useEffect(() => {
    const onResize = () => {
      const m = ref.current?.getBoundingClientRect()
      const sm = ref.current?.querySelector<HTMLElement>('.sb-submenu')?.getBoundingClientRect()
      if (m && sm) setFlip(m.right + sm.width > window.innerWidth && m.left - sm.width >= 0)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (sub !== null) setSub(null)
      else onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose, sub])
  useEffect(() => ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus(), [])
  // Opening a flyout from the keyboard moves focus into it.
  const focusSub = useRef(false)
  useEffect(() => {
    if (sub !== null && focusSub.current) ref.current?.querySelector<HTMLElement>('.sb-submenu button:not(:disabled)')?.focus()
    focusSub.current = false
  }, [sub])

  const levelButtons = (target: HTMLElement) => {
    const scope = target.closest('.sb-menu') as HTMLElement | null
    return [...(scope?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])].filter((b) => b.closest('.sb-menu') === scope)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const btns = levelButtons(t)
      const i = btns.indexOf(document.activeElement as HTMLElement)
      btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus()
    } else if (e.key === 'ArrowRight' && t.dataset.sub !== undefined) {
      e.preventDefault()
      focusSub.current = true
      setSub(Number(t.dataset.sub))
    } else if (e.key === 'ArrowLeft' && t.closest('.sb-submenu')) {
      e.preventDefault()
      ref.current?.querySelector<HTMLElement>('button[data-sub="' + sub + '"]')?.focus()
      setSub(null)
    }
  }
  const pick = (it: MenuItem) => {
    onClose()
    it.onSelect()
  }
  return (
    <div
      ref={ref}
      className="sb-menu no-drag"
      role="menu"
      data-edge-hold="context-menu"
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={onKeyDown}
    >
      {items.map((it, i) =>
        it.submenu ? (
          <div key={it.label} className="sb-menu-item" onPointerEnter={() => setSub(i)}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={sub === i}
              data-sub={i}
              className="sb-menu-parent"
              disabled={it.disabled}
              onClick={() => {
                focusSub.current = true
                setSub(i)
              }}
            >
              <span>{it.label}</span>
              <IconChevron />
            </button>
            {sub === i && (
              <div className={'sb-menu sb-submenu' + (flip ? ' flip' : '')} role="menu">
                {it.submenu.map((s) => (
                  <button key={s.label} role="menuitem" disabled={s.disabled} onClick={() => pick(s)}>
                    <span>{s.label}</span>
                    {s.secondary && <span className="sb-menu-secondary">{s.secondary}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            key={it.label}
            role="menuitem"
            disabled={it.disabled}
            className={it.danger ? 'danger' : undefined}
            onPointerEnter={() => setSub(null)}
            onClick={() => pick(it)}
          >
            {it.label}
          </button>
        ),
      )}
    </div>
  )
}
