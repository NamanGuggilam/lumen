import { summarize } from '../../../../shared/downloads'
import { useDownloads } from '../../downloads/store'
import { IconDownload } from '../../icons'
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

/** Footer button: always there; shows the progress ring (and the indicator test id) while something downloads. */
export function FooterDownloads() {
  const { actions } = useSidebar()
  const items = useDownloads((s) => s.items)
  const { active, fraction } = summarize(items)
  const on = active > 0
  return (
    <button
      type="button"
      className={'icon-btn sb-foot-btn' + (on ? ' sb-dl-on' : '')}
      title={on ? (active === 1 ? '1 download in progress' : `${active} downloads in progress`) : 'Downloads'}
      aria-label="Downloads"
      data-testid={on ? 'downloads-indicator' : 'footer-downloads'}
      onClick={() => void actions.openDownloads()}
    >
      {on ? <DownloadRing fraction={fraction} /> : <IconDownload />}
    </button>
  )
}
