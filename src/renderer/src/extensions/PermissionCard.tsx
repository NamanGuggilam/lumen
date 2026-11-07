import { useEffect, useRef } from 'react'
import { ExtensionIcon } from './parts'
import './extensions.css'

export interface PermissionCardProps {
  name: string
  icon: string | null
  version?: string
  permissions: string[]
  kind: 'install' | 'runtime'
  /** Install refused: show this instead of an Install button. */
  blockedReason?: string
  busy?: boolean
  error?: string
  onConfirm: () => void
  onCancel: () => void
  /** Overlay use: take focus so Esc cancels. */
  autoFocus?: boolean
}

/** What an extension can do, in plain words, with Allow/Install and Cancel. Never silent. Esc = cancel. */
export function PermissionCard({ name, icon, version, permissions, kind, blockedReason, busy, error, onConfirm, onCancel, autoFocus }: PermissionCardProps) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (autoFocus) root.current?.focus()
  }, [autoFocus])
  const title = blockedReason ? `${name} can't run in Lumen` : kind === 'install' ? `Add ${name}?` : `${name} wants more access`
  return (
    <div
      ref={root}
      className="extperm"
      role="alertdialog"
      aria-label={title}
      tabIndex={-1}
      data-testid="ext-permission"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <div className="extperm-head">
        <ExtensionIcon name={name} icon={icon} />
        <div className="extperm-title">
          <div className="extperm-name">{title}</div>
          {version && <div className="extperm-version tnum">Version {version}</div>}
        </div>
      </div>
      {blockedReason ? (
        <p className="extperm-blocked" role="status" data-testid="ext-blocked">
          {blockedReason}
        </p>
      ) : (
        <>
          <div className="extperm-lead">{kind === 'install' ? 'It will be able to:' : 'It is asking to:'}</div>
          <ul className="extperm-list">
            {permissions.length === 0 && <li>Run on its own, without access to your pages</li>}
            {permissions.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {error && (
        <p className="extperm-error" role="alert">
          {error}
        </p>
      )}
      <div className="extperm-actions">
        <span className="ext-grow" />
        <button type="button" className="btn btn-secondary" onClick={onCancel} data-testid="ext-cancel">
          {blockedReason ? 'Close' : 'Cancel'}
        </button>
        {!blockedReason && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm} data-testid="ext-allow">
            {kind === 'install' ? (busy ? 'Installing…' : 'Install') : 'Allow'}
          </button>
        )}
      </div>
    </div>
  )
}
