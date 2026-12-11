import { useEffect, useState } from 'react'
import './toastWrap.css'
import type { Toast } from '../../../../shared/model'
import type { SidebarActions } from './actions'
import { useSidebar } from './context'
import { TOAST_MS } from './model'

export function ToastCard({
  toast,
  actions,
}: {
  toast: Toast
  actions: Pick<SidebarActions, 'dismissToast' | 'restoreArchived'> & Partial<Pick<SidebarActions, 'unlockTab' | 'activateTab' | 'restoreSpace' | 'restorePanel' | 'importGoogleForTab' | 'createSuggestedFolder' | 'activateSpace'>>
}) {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || toast.kind === 'googleImport' || toast.kind === 'folderSuggest' || toast.kind === 'calendarSpace') return // these wait for an answer
    const t = setTimeout(() => void actions.dismissToast(toast.id), TOAST_MS)
    return () => clearTimeout(t)
  }, [paused, toast.id, actions])

  return (
    <div className={`toast${toast.text.length > 48 ? ' toast-wrap' : ''}`} role="status" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <span className="toast-text">{toast.text}</span>
      {toast.kind === 'archived' && (
        <>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button
            className="link"
            onClick={() => {
              void actions.restoreArchived(toast.archivedIds)
              void actions.dismissToast(toast.id)
            }}
          >
            Restore
          </button>
        </>
      )}
      {toast.kind === 'locked' && toast.tabId && actions.unlockTab && (
        <>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button
            className="link"
            onClick={() => {
              void actions.unlockTab?.(toast.tabId!)
              void actions.dismissToast(toast.id)
            }}
          >
            Unlock
          </button>
        </>
      )}
      {toast.kind === 'spaceDeleted' && toast.spaceId && actions.restoreSpace && (
        <>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button
            className="link"
            onClick={() => {
              void actions.restoreSpace?.(toast.spaceId!)
              void actions.dismissToast(toast.id)
            }}
          >
            Undo
          </button>
        </>
      )}
      {toast.kind === 'panelRemoved' && toast.panelId && actions.restorePanel && (
        <>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button
            className="link"
            onClick={() => {
              void actions.restorePanel?.(toast.panelId!)
              void actions.dismissToast(toast.id)
            }}
          >
            Undo
          </button>
        </>
      )}
      {toast.kind === 'snoozed' && toast.tabId && actions.activateTab && (
        <>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button
            className="link"
            onClick={() => {
              void actions.activateTab?.(toast.tabId!)
              void actions.dismissToast(toast.id)
            }}
          >
            Open
          </button>
        </>
      )}
      {toast.kind === 'googleImport' && toast.googleImport && toast.tabId && actions.importGoogleForTab && (
        <>
          <button className="link" onClick={() => void actions.importGoogleForTab?.(toast.tabId!, toast.googleImport!.browser, toast.id)}>
            Import from {toast.googleImport.name}
          </button>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button className="link" onClick={() => void actions.dismissToast(toast.id)}>
            Not now
          </button>
        </>
      )}
      {toast.kind === 'calendarSpace' && toast.spaceId && actions.activateSpace && (
        <>
          <button
            className="link"
            data-testid="toast-calendar-switch"
            onClick={() => {
              void actions.activateSpace?.(toast.spaceId!)
              void actions.dismissToast(toast.id)
            }}
          >
            Switch
          </button>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button className="link" onClick={() => void actions.dismissToast(toast.id)}>
            Not now
          </button>
        </>
      )}
      {toast.kind === 'folderSuggest' && toast.folderSuggest && actions.createSuggestedFolder && (
        <>
          <button className="link" onClick={() => void actions.createSuggestedFolder?.(toast.folderSuggest!.spaceId, toast.folderSuggest!.site)}>
            Create folder
          </button>
          <span className="toast-sep" aria-hidden="true">·</span>
          <button className="link" onClick={() => void actions.dismissToast(toast.id)}>
            Not now
          </button>
        </>
      )}
    </div>
  )
}

export function Toasts() {
  const { snapshot, actions } = useSidebar()
  if (snapshot.toasts.length === 0) return null
  return (
    <div className="toasts no-drag" aria-live="polite">
      {snapshot.toasts.map((t) => (
        <ToastCard key={t.id} toast={t} actions={actions} />
      ))}
    </div>
  )
}
