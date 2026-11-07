import { hostOf, sizeLabel, type DownloadEntry } from '../../../shared/downloads'
import { IconClose, IconFolder, IconOpenFile, IconReload, IconTrash } from '../icons'
import { relativeTime } from '../chrome/sidebar/model'

export interface DownloadRowProps {
  entry: DownloadEntry
  now: number
  /** Inline "open this file?" confirm is showing (risky type). */
  confirming?: boolean
  onOpen: () => void
  onConfirmOpen: () => void
  onDismissConfirm: () => void
  onShow: () => void
  onCancel: () => void
  onRetry: () => void
  onRemove: () => void
}

const STATE_LABEL = { cancelled: 'Cancelled', interrupted: 'Interrupted' } as const

/** One row: name, size / progress, source host, time, and the actions that fit its state. */
export function DownloadRow({ entry: d, now, confirming, onOpen, onConfirmOpen, onDismissConfirm, onShow, onCancel, onRetry, onRemove }: DownloadRowProps) {
  const active = d.state === 'progressing'
  const failed = d.state === 'cancelled' || d.state === 'interrupted'
  const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : null
  const meta = [failed ? STATE_LABEL[d.state as 'cancelled' | 'interrupted'] : sizeLabel(d), hostOf(d.url), relativeTime(d.startedAt, now)].filter(Boolean)
  return (
    <div className={`dl-row dl-${d.state}`} data-state={d.state} data-testid="download-row">
      <div className="dl-main">
        <div className="dl-name" title={d.path || d.filename}>
          {d.filename}
        </div>
        <div className="dl-meta">
          {meta.map((m, i) => (
            <span key={i} className={i === 0 && failed ? 'dl-flag' : undefined}>
              {m}
            </span>
          ))}
        </div>
        {active && (
          <div
            className={'dl-bar' + (pct === null ? ' indeterminate' : '')}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct ?? undefined}
          >
            <span style={pct === null ? undefined : { width: `${pct}%` }} />
          </div>
        )}
        {confirming && (
          <div className="dl-confirm" role="alertdialog" aria-label="Open this file?">
            <span className="dl-confirm-text">This type of file can run code on your computer. Open it anyway?</span>
            <span className="dl-actions">
              <button type="button" className="btn btn-secondary st-small dl-danger" autoFocus onClick={onConfirmOpen}>
                Open anyway
              </button>
              <button type="button" className="btn btn-ghost st-small" onClick={onDismissConfirm}>
                Cancel
              </button>
            </span>
          </div>
        )}
      </div>
      <div className="dl-actions">
        {d.state === 'completed' && (
          <>
            <button type="button" className="icon-btn" title="Open" aria-label="Open" onClick={onOpen}>
              <IconOpenFile />
            </button>
            <button type="button" className="icon-btn" title="Show in Finder" aria-label="Show in Finder" onClick={onShow}>
              <IconFolder />
            </button>
          </>
        )}
        {active && (
          <button type="button" className="icon-btn" title="Cancel" aria-label="Cancel" onClick={onCancel}>
            <IconClose />
          </button>
        )}
        {failed && (
          <button type="button" className="icon-btn" title="Retry" aria-label="Retry" onClick={onRetry}>
            <IconReload />
          </button>
        )}
        {!active && (
          <button type="button" className="icon-btn" title="Remove from list" aria-label="Remove from list" onClick={onRemove}>
            <IconTrash />
          </button>
        )}
      </div>
    </div>
  )
}
