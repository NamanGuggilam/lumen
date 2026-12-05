import { useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type MutableRefObject, type RefObject } from 'react'
import type { Space } from '../../../../shared/model'
import { createSpaceSwipe, SPACE_SWIPE, type SwipeCtx, type SwipeRelease } from '../../../../shared/spaceSwipe'
import type { SidebarActions } from './actions'
import { SidebarCtx, useSidebar } from './context'
import { buildSpaceView, normalSpaces, type SpaceView } from './model'
import { PageTree } from './PageTree'
import { SpaceHeadRow } from './TabHeader'
import { FavoritesGrid } from './Favorites'
import { PERSONAL_PROFILE_ID } from '../../../../shared/profiles'

/** Beyond the animation itself, how long to wait for the model to confirm a Space switch before giving up (ms). */
const CONFIRM_MS = 1500
/** Slack (ms) after the settle duration before the fallback timer finishes the animation. */
const SETTLE_SLACK_MS = 20
/** Targets that must not start a swipe: text entry and floating UI. */
const NO_SWIPE = 'input,textarea,select,[contenteditable],.sb-menu,.sb-pop,.sb-dialog-wrap,.sb-resize'

export interface SwipeLatest {
  spaces: Space[]
  /** The Space the sidebar is showing as current (the held one while a swipe lands). */
  activeSpaceId: string
  /** The model's active Space (already the new one while the swipe's snap is still animating). */
  realActiveSpaceId: string
  /** Keep showing this Space as current (null = follow the model). */
  setHeld: (id: string | null) => void
  actions: SidebarActions
  /** A drag, menu, picker, dialog or inline rename is open: wheel is not ours. */
  blocked: boolean
}

/**
 * Two-finger swipe between Spaces. The column track (header row + list) follows the wheel 1:1 through a
 * compositor-only transform written straight to the DOM (no React state or IPC per frame); the neighbouring Spaces
 * are mounted for the length of the gesture. On release it animates to the Space that is mostly showing with the
 * motion tokens, then calls `space:activate` once. The rail indicator is moved by the same offset.
 */
export function useSpaceSwipe(rootRef: RefObject<HTMLElement | null>, trackRef: RefObject<HTMLElement | null>, latest: MutableRefObject<SwipeLatest>, enabled: boolean) {
  const [live, setLive] = useState(false)
  /** The Space a finished swipe is switching to: its arrival must not replay the slide-in nudge. */
  const swipedTo = useRef<string | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const engaged = useRef(false)
  const activeId = latest.current.activeSpaceId

  // The sidebar now shows a different Space (the hold was released, or something else switched): drop the track in
  // the same commit, before paint, so the reused pane takes over with no jump.
  useLayoutEffect(() => {
    if (engaged.current) cleanupRef.current?.()
  }, [activeId])
  // The model confirmed the switch while the snap may still be animating.
  const realActive = latest.current.realActiveSpaceId
  const confirmRef = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    confirmRef.current?.()
  }, [realActive])
  useEffect(() => {
    swipedTo.current = null
  }, [activeId])

  useEffect(() => {
    const root = rootRef.current
    if (!root || !enabled) return
    const model = createSpaceSwipe()
    let flushTimer = 0
    let settleTimer = 0
    let confirmTimer = 0
    let settling = false
    /** The settle in progress can be finished early (a new swipe started during it). */
    let finishSettle: (() => void) | null = null
    /** Switched; waiting for the snapshot to confirm the new Space. */
    let awaiting = false
    /** A new swipe started while the previous one was landing: begin it as soon as the landing is done. */
    let pendingBegin = false
    let ctx: SwipeCtx = { hasPrev: false, hasNext: false, width: 1 }
    let geo: { tops: number[]; step: number; colors: string[]; idx: number } | null = null
    const track = () => trackRef.current
    const ind = () => root.querySelector<HTMLElement>('.sb-rail-ind')

    const moveIndicator = (pos: number) => {
      const i = ind()
      if (!i || !geo) return
      i.style.transform = `translate3d(0, ${(geo.tops[geo.idx] ?? 0) + pos * geo.step}px, 0)`
      const to = geo.colors[geo.idx + Math.sign(pos)] ?? geo.colors[geo.idx]
      const k = Math.min(1, Math.abs(pos))
      i.style.setProperty('--dot', k === 0 || !to ? (geo.colors[geo.idx] ?? '') : `color-mix(in srgb, ${geo.colors[geo.idx]} ${(1 - k) * 100}%, ${to})`)
    }
    const apply = (pos: number) => {
      const t = track()
      if (!t) return
      t.style.transform = `translate3d(${-pos * ctx.width}px, 0, 0)`
      moveIndicator(pos)
    }

    const cleanup = () => {
      window.clearTimeout(settleTimer)
      window.clearTimeout(confirmTimer)
      engaged.current = false
      settling = false
      finishSettle = null
      // A swipe that began while this one was landing carries on from the new Space (begun at its next event);
      // anything else left over in the model is dropped.
      // A model still in 'released' keeps swallowing that swipe's momentum: resetting it here made the rest of one
      // long swipe's tail look like a new swipe (a second switch).
      if (awaiting && !pendingBegin && model.phase !== 'released') model.reset()
      awaiting = false
      latest.current.setHeld(null) // never leave the sidebar held on the old Space
      const t = track()
      if (t) {
        t.classList.remove('is-settling')
        t.style.transform = ''
      }
      const i = ind()
      if (i) i.style.transform = ''
      // The rail's own active square takes over in the same frame: no fade between the two.
      root.dataset.swipeEnd = '1'
      delete root.dataset.swiping
      delete root.dataset.swipeSettle
      requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.swipeEnd))
      setLive(false)
    }
    cleanupRef.current = cleanup

    const begin = () => {
      engaged.current = true
      const { spaces, activeSpaceId } = latest.current
      const list = normalSpaces(spaces)
      const btns = [...root.querySelectorAll<HTMLElement>('.sb-rail-stack [data-space-id]')]
      const idx = list.findIndex((s) => s.id === activeSpaceId)
      geo = null
      if (btns.length === list.length && idx >= 0 && btns.length > 0) {
        const tops = btns.map((b) => b.offsetTop)
        geo = { tops, step: tops.length > 1 ? tops[1]! - tops[0]! : btns[0]!.offsetHeight, colors: list.map((s) => s.color), idx }
      }
      root.dataset.swiping = '1'
      setLive(true)
      // Ready both neighbours' pages now, while the fingers are still moving (their tabs may be suspended).
      if (idx >= 0) for (const n of [list[idx - 1], list[idx + 1]]) if (n) void latest.current.actions.prewarmSpace?.(n.id)
    }

    // The model switches the moment the fingers lift (the page appears while the snap animates; begin() prewarmed
    // it). The sidebar holds the old Space as "current" until the snap ends, then adopts the new one in one commit.
    let switchedTo: string | null = null
    let snapped = false
    const release = () => {
      window.clearTimeout(confirmTimer)
      confirmRef.current = null
      if (!switchedTo) return cleanup()
      switchedTo = null
      latest.current.setHeld(null) // re-render with the new Space; the activeId layout effect drops the track
    }
    const tryRelease = () => {
      if (snapped && switchedTo && latest.current.realActiveSpaceId === switchedTo) release()
    }
    const startSwitch = (r: SwipeRelease) => {
      switchedTo = null
      snapped = false
      if (r.target === 0) return
      const { spaces, activeSpaceId, actions } = latest.current
      const list = normalSpaces(spaces)
      const next = list[list.findIndex((s) => s.id === activeSpaceId) + r.target]
      if (!next) return
      switchedTo = next.id
      swipedTo.current = next.id
      awaiting = true
      latest.current.setHeld(activeSpaceId)
      confirmRef.current = tryRelease
      void actions.activateSpace(next.id)
    }
    const finish = (r: SwipeRelease) => {
      window.clearTimeout(settleTimer)
      settling = false
      snapped = true
      if (r.target === 0 || !switchedTo) return cleanup()
      tryRelease()
      // Never stay stuck if the confirmation is lost.
      if (switchedTo) confirmTimer = window.setTimeout(release, CONFIRM_MS)
    }

    const settle = (r: SwipeRelease) => {
      const t = track()
      if (!t) return cleanup()
      settling = true
      t.classList.add('is-settling')
      root.dataset.swipeSettle = '1'
      startSwitch(r)
      apply(r.target)
      const ms = parseFloat(getComputedStyle(t).transitionDuration) * 1000 || 0
      let done = false
      const end = () => {
        if (done) return
        done = true
        finishSettle = null
        t.removeEventListener('transitionend', onEnd)
        finish(r)
      }
      finishSettle = () => {
        // Jump to where the snap was going, without the transition, and switch now.
        t.classList.remove('is-settling')
        apply(r.target)
        end()
      }
      const onEnd = (e: TransitionEvent) => {
        if (e.target === t && e.propertyName === 'transform') end()
      }
      t.addEventListener('transitionend', onEnd)
      // No change to animate (already at the target, or motion off): `transitionend` never comes, so don't wait.
      if (ms === 0 || Math.abs(r.from - r.target) < 0.02) return end()
      settleTimer = window.setTimeout(end, ms + SETTLE_SLACK_MS)
    }

    const onWheel = (e: WheelEvent) => {
      const L = latest.current
      if (e.ctrlKey || e.deltaMode !== 0 || L.blocked || e.buttons !== 0) return
      if ((e.target as Element | null)?.closest?.(NO_SWIPE)) return
      const t = track()
      if (!t) return
      const list = normalSpaces(L.spaces)
      const idx = list.findIndex((s) => s.id === L.activeSpaceId)
      if (idx < 0) return // Inbox and Quick Search are not part of the sequence
      if (!settling) ctx = { hasPrev: idx > 0, hasNext: idx < list.length - 1, width: t.clientWidth || 1 }
      // Keep feeding the model while settling so the momentum tail is recognised as such.
      const u = model.push(e.deltaX, e.deltaY, e.timeStamp, ctx)
      if (u.consume) e.preventDefault()
      if (settling || awaiting) {
        // New fingers while the last swipe is still landing: land it now and keep the new gesture for afterwards.
        if (u.started) {
          pendingBegin = true
          if (settling) finishSettle?.()
        }
        return
      }
      if (pendingBegin) {
        pendingBegin = false
        if (model.phase === 'tracking') {
          begin()
          if (u.pos !== undefined) apply(u.pos)
        }
      }
      if (u.started) begin()
      if (u.pos !== undefined) apply(u.pos)
      if (u.release) settle(u.release)
      window.clearTimeout(flushTimer)
      flushTimer = window.setTimeout(() => {
        const r = model.flush()
        if (r?.release && !settling) {
          apply(r.pos ?? 0)
          settle(r.release)
        }
      }, SPACE_SWIPE.idleMs)
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      root.removeEventListener('wheel', onWheel)
      window.clearTimeout(flushTimer)
      window.clearTimeout(settleTimer)
      window.clearTimeout(confirmTimer)
      cleanupRef.current = null
      confirmRef.current = null
    }
  }, [rootRef, trackRef, latest, enabled])

  return { live, swipedTo }
}

/**
 * One Space's header row + tab list. The previous, current and next Space are rendered as a keyed list of these,
 * so when the active Space changes the pane that was already showing as the swipe preview simply becomes the
 * current one: no remount, its rows and favicons are already there (nothing pops in after a switch).
 * Neighbours sit one column to the side, inert (no focus, no pointer) and hidden until a swipe shows them.
 */
export function SpacePane({
  space,
  role,
  view,
  dir,
  bodyProps,
}: {
  space: Space
  role: 'current' | 'prev' | 'next'
  view?: SpaceView
  dir?: string
  bodyProps?: HTMLAttributes<HTMLDivElement>
}) {
  const ctx = useSidebar()
  const { snapshot } = ctx
  const current = role === 'current'
  const sub = useMemo(
    () => (current ? ctx : { ...ctx, snapshot: { ...snapshot, activeSpaceId: space.id, activeTabId: snapshot.activeTabBySpace?.[space.id] ?? null }, editing: null }),
    [current, ctx, snapshot, space.id],
  )
  const own = useMemo(() => buildSpaceView(snapshot, space.id), [snapshot.tabs, snapshot.folders, space.id])
  const profileOf = (id: string | null | undefined) => snapshot.spaces.find((s) => s.id === id)?.profileId ?? PERSONAL_PROFILE_ID
  const sameProfile = profileOf(space.id) === profileOf(snapshot.activeSpaceId)
  return (
    <div
      className={current ? 'sb-cur' : 'sb-nb'}
      data-side={current ? undefined : role}
      data-testid={current ? undefined : 'swipe-neighbor'}
      data-space-id={space.id}
      aria-hidden={current ? undefined : true}
      inert={!current}
    >
      <SidebarCtx.Provider value={sub}>
        <SpaceHeadRow />
        {/* Pinned (Arc-style grid) sits under the Space name. It belongs to the profile, so a neighbour from another
            profile (whose pinned tabs are not loaded) shows none until it becomes current. */}
        {(current || sameProfile) && <FavoritesGrid />}
        <div className={current ? 'sb-body no-drag' : 'sb-body'} {...(current ? bodyProps : {})}>
          <div className="sb-pane" data-dir={current ? dir : undefined}>
            <PageTree view={current && view ? view : own} extras={current} />
          </div>
        </div>
      </SidebarCtx.Provider>
    </div>
  )
}

/**
 * Rail peek: another Space's tabs over the column, without switching. Clicking a tab goes to it (and its Space).
 * Read-only in spirit: the same rows as the Space itself, so menus and drags still work on them.
 */
export function PeekPane({ space }: { space: Space }) {
  const ctx = useSidebar()
  const { snapshot } = ctx
  const sub = useMemo(
    () => ({ ...ctx, snapshot: { ...snapshot, activeSpaceId: space.id, activeTabId: snapshot.activeTabBySpace?.[space.id] ?? null }, editing: null }),
    [ctx, snapshot, space.id],
  )
  const view = useMemo(() => buildSpaceView(snapshot, space.id), [snapshot.tabs, snapshot.folders, space.id])
  return (
    <div
      className="sb-peek no-drag"
      data-testid="rail-peek"
      data-space-id={space.id}
      style={{ '--space-tint': space.color } as React.CSSProperties}
      onMouseEnter={() => ctx.railPeek?.hover(true)}
      onMouseLeave={() => ctx.railPeek?.hover(false)}
    >
      <SidebarCtx.Provider value={sub}>
        <SpaceHeadRow />
        <p className="sb-peek-hint">Peeking. Click a tab to go there.</p>
        <div className="sb-body">
          <div className="sb-pane">
            <PageTree view={view} />
          </div>
        </div>
      </SidebarCtx.Provider>
    </div>
  )
}
