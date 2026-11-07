import { useEffect, useRef, useState } from 'react'
import { summarize } from '../../../../shared/downloads'
import { useDownloads } from '../../downloads/store'
import { useSidebar } from './context'

const R = 6
const C = 2 * Math.PI * R

/** Small progress ring. `fraction` null = indeterminate (spins). Presentational. */
export function DownloadRing({ fraction }: { fraction: number | null }) {
  return (
    <svg className={'sb-dl-ring' + (fraction === null ? ' indeterminate' : '')} viewBox="0 0 16 16" aria-hidden>
      <circle className="sb-dl-track" cx="8" cy="8" r={R} />
      <circle
        className="sb-dl-arc"
        cx="8"
        cy="8"
        r={R}
        strokeDasharray={fraction === null ? `${C * 0.25} ${C}` : `${C * fraction} ${C}`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  )
}

/** Presentational button: fades in while `active > 0`, fades out when idle, then unmounts. */
export function DownloadsButton({ active, fraction, onClick }: { active: number; fraction: number | null; onClick: () => void }) {
  const [mounted, setMounted] = useState(active > 0)
  useEffect(() => {
    if (active > 0) setMounted(true)
  }, [active])
  const ref = useRef<HTMLButtonElement>(null)
  const on = active > 0
  // Unmount once the fade-out is done. transitionend can be skipped (interrupted fade-in), so also
  // fall back to the element's own transition duration (follows --dur / motion scale).
  useEffect(() => {
    if (on || !mounted) return
    const el = ref.current
    const ms = el ? parseFloat(getComputedStyle(el).transitionDuration) * 1000 : 0
    const t = window.setTimeout(() => setMounted(false), (Number.isFinite(ms) ? ms : 0) + 50)
    return () => window.clearTimeout(t)
  }, [on, mounted])
  if (!mounted) return null
  return (
    <button
      ref={ref}
      type="button"
      className={'icon-btn sb-dl' + (on ? ' on' : '')}
      title={active === 1 ? '1 download in progress' : `${active} downloads in progress`}
      aria-label="Downloads"
      data-testid="downloads-indicator"
      onClick={onClick}
    >
      <DownloadRing fraction={fraction} />
    </button>
  )
}

/** Sidebar bottom strip: shows only while something is downloading. */
export function DownloadsIndicator() {
  const { actions } = useSidebar()
  const items = useDownloads((s) => s.items)
  const { active, fraction } = summarize(items)
  return <DownloadsButton active={active} fraction={fraction} onClick={() => void actions.openDownloads()} />
}
