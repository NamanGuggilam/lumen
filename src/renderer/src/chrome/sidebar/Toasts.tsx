import { useEffect, useState } from 'react'
import type { Toast } from '../../../../shared/model'
import { useSidebar } from './context'
import { TOAST_MS } from './model'

function ToastPill({ toast }: { toast: Toast }) {
  const { actions } = useSidebar()
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return
    const t = setTimeout(() => void actions.dismissToast(toast.id), TOAST_MS)
    return () => clearTimeout(t)
  }, [paused, toast.id, actions])

  return (
    <div className="sb-toast" role="status" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <span className="sb-toast-text">{toast.text}</span>
      {toast.kind === 'archived' && (
        <>
          <span aria-hidden="true">·</span>
          <button
            className="sb-link"
            onClick={() => {
              void actions.restoreArchived(toast.archivedIds)
              void actions.dismissToast(toast.id)
            }}
          >
            Restore
          </button>
        </>
      )}
    </div>
  )
}

export function Toasts() {
  const { snapshot } = useSidebar()
  if (snapshot.toasts.length === 0) return null
  return (
    <div className="sb-toasts no-drag" aria-live="polite">
      {snapshot.toasts.map((t) => (
        <ToastPill key={t.id} toast={t} />
      ))}
    </div>
  )
}
