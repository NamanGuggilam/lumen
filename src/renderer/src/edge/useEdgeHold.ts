import { useEffect, useRef, type RefObject } from 'react'

export type EdgeHoldFn = (reason: string, on: boolean) => void
export type EdgeInsideFn = (on: boolean) => void

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

/** True if the element is a text-entry target (typing / rename). */
export function isEditableTarget(el: Element | null): boolean {
  return !!el && typeof el.matches === 'function' && el.matches(EDITABLE)
}

/**
 * Reports edge holds for a floating panel automatically:
 *  - 'typing': focus inside an input/textarea/contenteditable within the panel root
 *  - each distinct `[data-edge-hold]` value present in the document (default 'menu'; use
 *    data-edge-hold="rename" etc. for other reasons): menus, popovers, rename fields
 *  - 'drag': a pointer press inside the panel until release/cancel, and HTML5 drags
 * plus mouseenter/mouseleave of the root → `inside`.
 */
export function useEdgeHold(rootRef: RefObject<HTMLElement | null>, hold: EdgeHoldFn, inside: EdgeInsideFn): void {
  const holdRef = useRef(hold)
  const insideRef = useRef(inside)
  holdRef.current = hold
  insideRef.current = inside

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const doc = root.ownerDocument
    const win = doc.defaultView ?? window
    const active = new Set<string>()
    const set = (reason: string, on: boolean) => {
      if (on === active.has(reason)) return
      if (on) active.add(reason)
      else active.delete(reason)
      holdRef.current(reason, on)
    }

    const onFocusIn = (e: FocusEvent) => set('typing', isEditableTarget(e.target as Element | null))
    const onFocusOut = (e: FocusEvent) => {
      // Moving focus between two fields keeps the hold.
      set('typing', isEditableTarget(e.relatedTarget as Element | null) && root.contains(e.relatedTarget as Node))
    }
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) set('drag', true)
    }
    const onUp = () => set('drag', false)
    const onDragStart = () => set('drag', true)
    const onEnter = () => insideRef.current(true)
    const onLeave = () => insideRef.current(false)

    let seen = new Set<string>()
    const scan = () => {
      const now = new Set<string>()
      doc.querySelectorAll('[data-edge-hold]').forEach((el) => {
        now.add(el.getAttribute('data-edge-hold') || 'menu')
      })
      for (const r of now) set(r, true)
      for (const r of seen) if (!now.has(r)) set(r, false)
      seen = now
    }
    const mo = new MutationObserver(scan)
    mo.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-edge-hold'] })
    scan()

    root.addEventListener('focusin', onFocusIn)
    root.addEventListener('focusout', onFocusOut)
    root.addEventListener('pointerdown', onDown)
    root.addEventListener('dragstart', onDragStart)
    win.addEventListener('pointerup', onUp, true)
    win.addEventListener('pointercancel', onUp, true)
    win.addEventListener('dragend', onUp, true)
    win.addEventListener('drop', onUp, true)
    root.addEventListener('mouseenter', onEnter)
    root.addEventListener('mouseleave', onLeave)

    return () => {
      mo.disconnect()
      root.removeEventListener('focusin', onFocusIn)
      root.removeEventListener('focusout', onFocusOut)
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('dragstart', onDragStart)
      win.removeEventListener('pointerup', onUp, true)
      win.removeEventListener('pointercancel', onUp, true)
      win.removeEventListener('dragend', onUp, true)
      win.removeEventListener('drop', onUp, true)
      root.removeEventListener('mouseenter', onEnter)
      root.removeEventListener('mouseleave', onLeave)
      for (const r of [...active]) set(r, false) // release everything on unmount
    }
  }, [rootRef])
}
