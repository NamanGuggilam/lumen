import type { CSSProperties } from 'react'
import type { Profile } from '../../../../shared/profiles'

/** Space editor row: which profile (session: logins, cookies) the Space uses. Private Spaces never have one. */
export function ProfilePicker({ profiles, value, onChange, isPrivate }: { profiles: Profile[]; value: string; onChange: (id: string) => void; isPrivate?: boolean }) {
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
      </select>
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
