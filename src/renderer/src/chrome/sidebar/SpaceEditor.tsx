import { ColorWheel } from './ColorWheel'
import { useRef, useState, type CSSProperties } from 'react'
import { SPACE_PALETTE, type Space } from '../../../../shared/model'
import { lucideIconValue, searchSpaceIcons } from '../../../../shared/spaceIcons'
import { IconBack, IconForward, IconSearch } from '../../icons'
import { Glyph } from './spaceIcons'
import { useSidebar } from './context'
import { useDismiss, useHold } from './menu'
import { PERSONAL_PROFILE_ID } from '../../../../shared/profiles'
import { NEW_PROFILE, ProfilePicker, ProfileSwitchConfirm } from './ProfilePicker'
import { isHexColor, moveId, normalSpaces } from './model'

export const PRIVATE_COPY = 'Private — nothing saved after you quit'

export function PrivateToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="sb-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{PRIVATE_COPY}</span>
    </label>
  )
}

/** Searchable Lucide icon picker with an "Automatic" choice (icon follows the Space name; the rail shows a colour circle). */
export function IconPicker({ value, onChange, initialQuery = '' }: { value: string; onChange: (v: string) => void; initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery)
  const names = searchSpaceIcons(q)
  return (
    <div className="sb-icon-picker" data-testid="icon-picker">
      <label className="sb-icon-search">
        <IconSearch />
        <input
          className="sb-input"
          aria-label="Search icons"
          placeholder="Search icons"
          value={q}
          spellCheck={false}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </label>
      <div className="sb-icon-grid" role="radiogroup" aria-label="Icon">
        {names.map((n) => (
          <button
            key={n}
            role="radio"
            aria-checked={value === lucideIconValue(n)}
            aria-label={n.replace(/-/g, ' ')}
            title={n.replace(/-/g, ' ')}
            className="sb-icon-opt"
            data-icon={n}
            onClick={() => onChange(lucideIconValue(n))}
          >
            <Glyph name={n} />
          </button>
        ))}
        {names.length === 0 && <span className="sb-profile-note sb-icon-empty">No icons match</span>}
      </div>
      <div className="sb-pop-row">
        <span className="sb-profile-note">{value ? 'Icon chosen' : 'Icon follows the name'}</span>
        <span className="sb-spacer" />
        <button className={'sb-link' + (value ? '' : ' active')} aria-pressed={!value} data-testid="icon-auto" onClick={() => onChange('')}>
          Automatic
        </button>
      </div>
    </div>
  )
}

/** Create (no `space`) or edit a Space. Opens below the Space row. */
export function SpaceEditor({ space, onClose }: { space?: Space; onClose: () => void }) {
  const { snapshot, actions } = useSidebar()
  const ref = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(space?.name ?? '')
  const [color, setColor] = useState(space?.color ?? SPACE_PALETTE[0]!)
  const [hex, setHex] = useState(space?.color ?? SPACE_PALETTE[0]!)
  const [icon, setIcon] = useState(space?.icon ?? '')
  const [isPrivate, setPrivate] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const profiles = snapshot.profiles ?? []
  const [profileId, setProfileId] = useState(space?.profileId ?? PERSONAL_PROFILE_ID)
  const [switching, setSwitching] = useState(false)
  const [newProfile, setNewProfile] = useState('')
  const ids = normalSpaces(snapshot.spaces).map((s) => s.id)
  useHold('space-editor', true)
  useDismiss(ref, onClose)

  const pick = (c: string) => {
    setColor(c)
    setHex(c)
  }
  const profileChanged = !!space && !space.private && profileId !== (space.profileId ?? PERSONAL_PROFILE_ID)
  const save = async (confirmed = false) => {
    if (profileChanged && !confirmed) {
      setSwitching(true)
      return
    }
    const finalName = name.trim() || space?.name || 'Space'
    let chosen = profileId
    if (chosen === NEW_PROFILE) {
      // "New profile…": make the profile first (a blank name falls back to the Space's name).
      const made = await actions.createProfile(newProfile.trim() || finalName)
      chosen = made.id
    }
    if (space) {
      void actions.updateSpace(space.id, { name: finalName, color, icon })
      if (profileChanged) void actions.setSpaceProfile(space.id, chosen)
    } else void actions.createSpace({ name: finalName, color, icon: icon || undefined, private: isPrivate || undefined, profileId: isPrivate ? undefined : chosen })
    onClose()
  }

  return (
    <div ref={ref} className="sb-pop" role="dialog" aria-label={space ? 'Edit Space' : 'New Space'} data-edge-hold="space-editor">
      <input
        className="sb-input sb-pop-name"
        autoFocus
        placeholder="Space name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape') onClose()
        }}
      />
      {/* Any colour: drag the dot. On an existing Space the colour applies as you let go, so you see it on the window. */}
      <ColorWheel
        value={color}
        onChange={pick}
        onCommit={(c) => {
          if (space) void actions.updateSpace(space.id, { color: c })
        }}
      />
      <div className="sb-swatches" role="radiogroup" aria-label="Colour">
        {SPACE_PALETTE.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={c.toLowerCase() === color.toLowerCase()}
            aria-label={c}
            className="sb-swatch"
            style={{ '--swatch': c } as CSSProperties}
            onClick={() => pick(c)}
          />
        ))}
      </div>
      <div className="sb-pop-row">
        <span className="sb-swatch sb-swatch-preview" style={{ '--swatch': color } as CSSProperties} />
        <input
          className="sb-input"
          aria-label="Custom hex colour"
          value={hex}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            setHex(e.target.value)
            if (isHexColor(e.target.value)) setColor(e.target.value.toLowerCase())
          }}
        />
      </div>
      <IconPicker value={icon} onChange={setIcon} />
      {!space && <PrivateToggle checked={isPrivate} onChange={setPrivate} />}
      {(profiles.length > 0 || !space) && (
        <ProfilePicker
          profiles={profiles}
          value={profileId}
          onChange={(id) => {
            setProfileId(id)
            setSwitching(false)
          }}
          isPrivate={space ? space.private : isPrivate}
          allowNew={!space}
          newName={newProfile}
          onNewName={setNewProfile}
          onSubmit={() => void save()}
        />
      )}
      {switching && (
        <ProfileSwitchConfirm profileName={profiles.find((p) => p.id === profileId)?.name ?? 'that profile'} onCancel={() => setSwitching(false)} onConfirm={() => void save(true)} />
      )}
      <div className="sb-pop-row sb-pop-foot">
        {space && (
          <>
            <button
              className="icon-btn"
              title="Move left"
              disabled={ids.indexOf(space.id) <= 0}
              onClick={() => actions.reorderSpaces(moveId(ids, space.id, -1))}
            >
              <IconBack />
            </button>
            <button
              className="icon-btn"
              title="Move right"
              disabled={ids.indexOf(space.id) >= ids.length - 1}
              onClick={() => actions.reorderSpaces(moveId(ids, space.id, 1))}
            >
              <IconForward />
            </button>
            {confirming ? (
              <button
                className="sb-link danger"
                onClick={() => {
                  void actions.deleteSpace(space.id)
                  onClose()
                }}
              >
                Confirm delete
              </button>
            ) : (
              <button className="sb-link danger" disabled={ids.length <= 1} onClick={() => setConfirming(true)}>
                Delete
              </button>
            )}
          </>
        )}
        <span className="sb-spacer" />
        <button className="sb-link" onClick={onClose}>
          Cancel
        </button>
        <button className="sb-primary" data-testid="space-editor-submit" onClick={() => void save()}>
          {space ? 'Save' : 'Create Space'}
        </button>
      </div>
    </div>
  )
}
