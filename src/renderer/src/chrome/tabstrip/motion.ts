/**
 * Motion in the tab bar. Durations and curves are CSS tokens (tabstrip.css); this only decides what is drawn.
 *
 * - A tab or chip that appears after the bar has settled grows in (class `enter`, set once when it mounts).
 * - One that goes stays drawn while it shrinks away (class `leaving`), then is dropped when its animation ends.
 * - When the same tabs come back in another order (a drag), each slides from where it was to where it is.
 *
 * Nothing animates on the first paint or when the Space changes: the whole bar is new then.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type RefObject } from 'react'
import { departed, withLeaving, type Leaving } from '../../../../shared/tabStrip'

export interface Motion {
  /** Mounted after the bar settled: grow in. */
  enter: boolean
  leaving: boolean
  onGone(): void
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function useStripMotion<T>(entries: readonly T[], keyOf: (t: T) => string, scope: string | null, root: RefObject<HTMLElement | null>) {
  // Settled: one frame after this Space's bar was first drawn.
  const [settledScope, setSettledScope] = useState<string | null>(null)
  useEffect(() => {
    const r = requestAnimationFrame(() => setSettledScope(scope))
    return () => cancelAnimationFrame(r)
  }, [scope])
  const settled = settledScope === scope

  const [leaving, setLeaving] = useState<Leaving<T>[]>([])
  const prev = useRef<{ scope: string | null; entries: readonly T[]; left: Map<string, number> }>({ scope, entries, left: new Map() })
  useLayoutEffect(() => {
    const was = prev.current
    const els = [...(root.current?.querySelectorAll<HTMLElement>('[data-k]:not([data-leaving])') ?? [])]
    const left = new Map(els.map((el) => [el.dataset.k!, el.offsetLeft]))
    prev.current = { scope, entries, left }
    if (was.scope !== scope || !settled || reducedMotion()) {
      setLeaving((l) => (l.length ? [] : l))
      return
    }
    const now = new Set(entries.map(keyOf))
    const gone = departed(was.entries, entries, keyOf)
    setLeaving((l) => {
      const kept = l.filter((x) => !now.has(x.key))
      return gone.length || kept.length !== l.length ? [...kept, ...gone] : l
    })
    // Same things, new order: slide each from its old place (first, last, invert, play).
    const sameSet = was.entries.length === entries.length && was.entries.every((e) => now.has(keyOf(e)))
    if (!sameSet || was.entries.every((e, i) => keyOf(e) === keyOf(entries[i]!))) return
    for (const el of els) {
      const from = was.left.get(el.dataset.k!)
      const dx = from === undefined ? 0 : from - el.offsetLeft
      if (!dx) continue
      el.style.transition = 'none'
      el.style.transform = `translateX(${dx}px)`
      void el.offsetWidth // commit the start position before letting it go
      el.style.transition = ''
      el.style.transform = ''
    }
  }, [entries, scope, settled])

  const drop = useCallback((key: string) => setLeaving((l) => l.filter((x) => x.key !== key)), [])
  const shown = withLeaving(entries, leaving, keyOf).map((o) => ({
    item: o.item,
    key: o.key,
    motion: { enter: settled, leaving: o.leaving, onGone: () => drop(o.key) } satisfies Motion,
  }))
  return { shown, settled }
}

/** Props for a tab or chip element: its key for the slide, the enter/leaving classes, and the end of its exit. */
export function useMotionProps(key: string, motion: Motion) {
  // Decided once, when the element mounts: a later re-render must not restart or cut the animation.
  const [enter] = useState(motion.enter)
  return {
    cls: `${enter ? ' enter' : ''}${motion.leaving ? ' leaving' : ''}`,
    props: {
      'data-k': key,
      'data-leaving': motion.leaving ? 'true' : undefined,
      onAnimationEnd: (e: AnimationEvent<HTMLElement>) => {
        if (motion.leaving && e.target === e.currentTarget && e.animationName === 'ts-out') motion.onGone()
      },
    },
  }
}
