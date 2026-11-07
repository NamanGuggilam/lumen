import { useEffect, useState } from 'react'
import type { EventMap } from '../../../../shared/ipc'
import { IconBack, IconForward } from '../../icons'
import './navSwipe.css'

type Swipe = NonNullable<EventMap['nav:swipe']>

/**
 * Back / forward arrow for the two-finger page swipe. Main slides the page view sideways with the fingers; this
 * sits in the strip that uncovers (the chrome view is under the page), fading in with progress and filling in
 * once releasing would navigate.
 */
export function NavSwipeArrow({ swipe }: { swipe: Swipe | null }) {
  if (!swipe) return null
  const { dir, amount, rect, shift, armed } = swipe
  const gapCentre = dir === 'back' ? rect.x + shift / 2 : rect.x + rect.width + shift / 2
  return (
    <div
      className="nav-swipe"
      data-dir={dir}
      data-armed={armed ? 'true' : undefined}
      data-testid="nav-swipe-arrow"
      aria-hidden
      style={{ left: gapCentre, top: rect.y + rect.height / 2, opacity: Math.min(1, amount * 1.4) }}
    >
      {dir === 'back' ? <IconBack /> : <IconForward />}
    </div>
  )
}

export function useNavSwipe(): Swipe | null {
  const [swipe, setSwipe] = useState<Swipe | null>(null)
  useEffect(() => window.browserAPI.on('nav:swipe', (s) => setSwipe(s ?? null)), [])
  return swipe
}
