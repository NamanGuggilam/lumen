import type { CSSProperties } from 'react'
import { PROFILE_NAME_MAX, type Profile } from '../../../../shared/profiles'

/** Space editor row: which profile (session: logins, cookies) the Space uses. Private Spaces never have one. */
export const NEW_PROFILE = '__new__'

export function ProfilePicker({
  profiles,
  value,
  onChange,
  isPrivate,
  allowNew,
  newName = '',
  onNewName,
  onSubmit,
}: {
  profiles: Profile[]
  value: string
  onChange: (id: string) => void
  isPrivate?: boolean
  /** Offer "New profile…" (new-Space dialog). Picking it shows a name field. */
  allowNew?: boolean
  newName?: string
  onNewName?: (name: string) => void
  onSubmit?: () => void
}) {
  if (isPrivate)
    return (
      <div className="sb-profile-row" role="group" aria-label="Profile">
        <span className="sb-profile-note">Private: no profile</span>
      </div>
    )
  const current = profiles.find((p) => p.id === value)
  return (
    <div className="sb-profile-row" role="group" aria-label="Profile">
      <span className="sb-profile-dot" style={{ '--swatch': current?.color } as CSSProperties} />
      <select className="sb-input" aria-label="Profile" value={value} onChange={(e) => onChange(e.target.value)}>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {allowNew && <option value={NEW_PROFILE}>New profile…</option>}
      </select>
      {allowNew && value === NEW_PROFILE && (
        <input
          className="sb-input"
          aria-label="New profile name"
          placeholder="Profile name"
          autoFocus
          maxLength={PROFILE_NAME_MAX}
          value={newName}
          onChange={(e) => onNewName?.(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') onSubmit?.()
          }}
        />
      )}
    </div>
  )
}

/** Calm confirm shown before a Space's tabs move to another session. */
export function ProfileSwitchConfirm({ profileName, onConfirm, onCancel }: { profileName: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="sb-profile-confirm" role="alertdialog" aria-label="Change profile">
      <span>{`Tabs in this Space will reload and use ${profileName}'s logins`}</span>
      <div className="sb-pop-row">
        <button className="sb-link" onClick={onCancel}>
          Cancel
        </button>
        <span className="sb-spacer" />
        <button className="sb-primary" onClick={onConfirm}>
          Reload tabs
        </button>
      </div>
    </div>
  )
}
