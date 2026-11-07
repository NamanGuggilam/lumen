import { useState } from 'react'
import { errorCopy, type LoadErrorInfo } from '../../../shared/netError'

export interface ErrorCardActions {
  retry: () => void
  back: () => void
  proceed: () => void
}

/**
 * Page-card content for a failed main-frame load (the native view is hidden behind it).
 * Calm like the crash card; certificate errors lead with "Go back" and tuck "Proceed anyway" under Advanced.
 */
export function ErrorCard({ error, actions }: { error: LoadErrorInfo; actions: ErrorCardActions }) {
  const [advanced, setAdvanced] = useState(false)
  const copy = errorCopy(error.kind)
  const cert = error.kind === 'cert'
  return (
    <div className="card-message error-card" data-error-kind={error.kind}>
      <div className="card-title serif">{copy.title}</div>
      <div className="card-sub error-host">{error.host}</div>
      <p className="error-body">{copy.body}</p>
      {cert && error.reason && <p className="error-body error-reason">{error.reason}</p>}
      <div className="error-actions">
        {cert ? (
          <button className="btn btn-primary" onClick={actions.back}>
            Go back
          </button>
        ) : (
          <button className="btn btn-primary" onClick={actions.retry}>
            Try again
          </button>
        )}
      </div>
      {cert && error.canProceed && (
        <div className="error-advanced">
          {!advanced ? (
            <button className="link" onClick={() => setAdvanced(true)}>
              Advanced
            </button>
          ) : (
            <>
              <p className="error-body">If you trust this site, you can continue for this session only. Your information may be exposed.</p>
              <button className="btn btn-secondary" onClick={actions.proceed}>
                Proceed anyway
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
