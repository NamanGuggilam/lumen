import { useRef, useState } from 'react'
import { MAX_PINNED_EXTENSIONS, type ExtensionInfo } from '../../../../shared/extensions'
import { PERSONAL_PROFILE_ID } from '../../../../shared/profiles'
import type { Space } from '../../../../shared/model'
import { IconClose, IconHelp, IconPlus, IconReset } from '../../icons'
import { useSidebar } from './context'
import { useDismiss, useHold } from './menu'
import { Favicon } from './parts'
import { SpaceGlyph } from './spaceIcons'

/** On/off switch (a button with role=switch so it is keyboard and screen-reader friendly). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="sb-switch" onClick={() => onChange(!checked)}>
      <span className="sb-switch-knob" />
    </button>
  )
}

/** (?) next to a preference: the explanation shows on hover or focus. */
export function HelpTip({ text }: { text: string }) {
  return (
    <span className="sb-help" tabIndex={0} role="img" aria-label={text} data-tip={text} title={text}>
      <IconHelp />
    </span>
  )
}

export const SEPARATE_PROFILE_HELP = 'Give this Space its own logins and cookies, kept apart from your Personal profile.'
export const INCOGNITO_HELP = 'No history is kept, and cookies and site data are cleared when you quit. This Space and its tabs are not saved.'
export const PROFILE_LOGIN_NOTE = 'Logins differ per profile: sign in again here, or import your Google sign-in.'
export const INCOGNITO_WARNING = 'Its tabs reload in a private session and this Space is not kept: it is gone when you quit. Your profile data stays untouched.'
export const RESET_WARNING = 'Back to the Personal profile, Incognito off and no pinned extensions. Tabs reload.'

/** The presentational body (also drawn in the design gallery with fixed state). */
export function SpaceSettingsView({
  space,
  separate,
  extensions,
  profileName,
  confirm = null,
  busy,
  onReset,
  onSeparate,
  onIncognito,
  onUnpin,
  onPin,
  onConfirm,
  onCancelConfirm,
  onOpenImport,
  onEdit,
  initialAdding = false,
}: {
  space: Pick<Space, 'id' | 'name' | 'icon' | 'private'>
  separate: boolean
  extensions: ExtensionInfo[]
  profileName?: string
  /** An inline confirmation in progress: turning Incognito on, or Reset. */
  confirm?: 'incognito' | 'reset' | null
  busy?: boolean
  onReset: () => void
  onSeparate: (on: boolean) => void
  onIncognito: (on: boolean) => void
  onUnpin: (ext: ExtensionInfo) => void
  onPin: (ext: ExtensionInfo) => void
  onConfirm: () => void
  onCancelConfirm: () => void
  onOpenImport?: () => void
  /** Opens the Space editor (colour, icon, order, delete). */
  onEdit?: () => void
  initialAdding?: boolean
}) {
  const pinned = extensions.filter((e) => e.pinnedSpaceIds?.includes(space.id))
  const available = extensions.filter((e) => e.enabled && !e.blockedReason && !e.pinnedSpaceIds?.includes(space.id))
  const [adding, setAdding] = useState(initialAdding)
  const full = pinned.length >= MAX_PINNED_EXTENSIONS
  return (
    <div className="sb-pop sb-space-settings" role="dialog" aria-label={`Settings for ${space.name}`} data-edge-hold="space-settings" data-testid="space-settings">
      <div className="sb-ss-head">
        <SpaceGlyph space={space} className="sb-ss-glyph" />
        <span className="sb-ss-title">Settings for {space.name}</span>
        <button className="sb-chip" onClick={onReset} disabled={busy} data-testid="space-reset">
          <IconReset />
          Reset
        </button>
      </div>
      {confirm === 'reset' && (
        <div className="sb-profile-confirm" role="alertdialog" aria-label="Reset Space settings" data-testid="reset-confirm">
          <span>{RESET_WARNING}</span>
          <div className="sb-pop-row">
            <button className="sb-link" onClick={onCancelConfirm}>
              Cancel
            </button>
            <span className="sb-spacer" />
            <button className="sb-primary" onClick={onConfirm}>
              Reset
            </button>
          </div>
        </div>
      )}

      <div className="sb-ss-section">
        <div className="sb-ss-label">Preferences</div>
        <div className="sb-ss-pref">
          <span className="sb-ss-name">Separate profile</span>
          <HelpTip text={SEPARATE_PROFILE_HELP} />
          <span className="sb-spacer" />
          <Switch label="Separate profile" checked={separate} disabled={busy || !!space.private} onChange={onSeparate} />
        </div>
        {separate && !space.private && (
          <div className="sb-ss-note" data-testid="profile-note">
            {profileName ? `Using the ${profileName} profile. ` : ''}
            {PROFILE_LOGIN_NOTE}
            {onOpenImport && (
              <>
                {' '}
                <button className="sb-link" onClick={onOpenImport}>
                  Import Google sign-in
                </button>
              </>
            )}
          </div>
        )}
        <div className="sb-ss-pref">
          <span className="sb-ss-name">Incognito</span>
          <HelpTip text={INCOGNITO_HELP} />
          <span className="sb-spacer" />
          <Switch label="Incognito" checked={!!space.private || confirm === 'incognito'} disabled={busy} onChange={onIncognito} />
        </div>
        {confirm === 'incognito' && (
          <div className="sb-profile-confirm" role="alertdialog" aria-label="Turn on Incognito" data-testid="incognito-confirm">
            <span>{INCOGNITO_WARNING}</span>
            <div className="sb-pop-row">
              <button className="sb-link" onClick={onCancelConfirm}>
                Cancel
              </button>
              <span className="sb-spacer" />
              <button className="sb-primary" onClick={onConfirm}>
                Turn on Incognito
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="sb-ss-section">
        <div className="sb-ss-label">Pinned extensions</div>
        {space.private ? (
          <div className="sb-ss-note">Extensions don't run in Incognito Spaces.</div>
        ) : extensions.length === 0 ? (
          <div className="sb-ss-note">You have no extensions installed.</div>
        ) : (
          <>
            {pinned.length === 0 && <div className="sb-ss-note">None pinned to this Space.</div>}
            {pinned.map((e) => (
              <div key={e.id} className="sb-ss-ext" data-testid="pinned-ext">
                <Favicon url={e.icon ?? undefined} />
                <span className="sb-title">{e.name}</span>
                <button className="icon-btn" title={`Unpin ${e.name}`} aria-label={`Unpin ${e.name}`} onClick={() => onUnpin(e)}>
                  <IconClose />
                </button>
              </div>
            ))}
            <button
              className="sb-ss-add"
              aria-expanded={adding}
              disabled={busy || (full && !adding) || available.length === 0}
              title={full ? `You can pin up to ${MAX_PINNED_EXTENSIONS} extensions to a Space` : available.length === 0 ? 'Every installed extension is already pinned' : 'Pin an extension'}
              data-testid="pin-add"
              onClick={() => setAdding((a) => !a)}
            >
              <IconPlus />
              Add…
            </button>
            {adding && !full && (
              <div className="sb-ss-pick" role="listbox" aria-label="Installed extensions">
                {available.map((e) => (
                  <button
                    key={e.id}
                    role="option"
                    aria-selected={false}
                    className="sb-ss-ext pick"
                    onClick={() => {
                      onPin(e)
                      setAdding(false)
                    }}
                  >
                    <Favicon url={e.icon ?? undefined} />
                    <span className="sb-title">{e.name}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {onEdit && (
        <div className="sb-pop-row sb-pop-foot">
          <button className="sb-link" onClick={onEdit} data-testid="space-edit">
            Name, colour and icon…
          </button>
        </div>
      )}
    </div>
  )
}

/** Space settings popover (the gear beside the Space name). Wired to the sidebar actions. */
export function SpaceSettings({ spaceId, onClose }: { spaceId: string; onClose: () => void }) {
  const { snapshot, actions, extensions, openSpaceEditor } = useSidebar()
  const ref = useRef<HTMLDivElement>(null)
  const space = snapshot.spaces.find((s) => s.id === spaceId)
  const [confirm, setConfirm] = useState<'incognito' | 'reset' | null>(null)
  const [busy, setBusy] = useState(false)
  useHold('space-settings', true)
  useDismiss(ref, onClose)
  if (!space) return null
  const profiles = snapshot.profiles ?? []
  const profile = profiles.find((p) => p.id === (space.profileId ?? PERSONAL_PROFILE_ID))
  const separate = !space.private && !!space.profileId && space.profileId !== PERSONAL_PROFILE_ID

  const run = async (fn: () => Promise<unknown> | unknown) => {
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }
  const setSeparate = (on: boolean) =>
    run(async () => {
      if (!on) return actions.setSpaceProfile(space.id, PERSONAL_PROFILE_ID)
      // Its own profile, named after the Space: reuse one that already has that name, else make it.
      const existing = profiles.find((p) => p.id !== PERSONAL_PROFILE_ID && p.name.trim().toLowerCase() === space.name.trim().toLowerCase())
      const target = existing ?? (await actions.createProfile(space.name))
      await actions.setSpaceProfile(space.id, target.id)
    })
  const reset = () =>
    run(async () => {
      if (space.private) await actions.setSpacePrivate(space.id, false)
      await actions.setSpaceProfile(space.id, PERSONAL_PROFILE_ID)
      for (const e of extensions) if (e.pinnedSpaceIds?.includes(space.id)) await actions.pinExtensionToSpace(e.id, space.id, false)
    })

  return (
    <div ref={ref}>
      <SpaceSettingsView
        space={space}
        separate={separate}
        extensions={extensions}
        profileName={profile?.name}
        confirm={confirm}
        busy={busy}
        onReset={() => setConfirm('reset')}
        onSeparate={(on) => void setSeparate(on)}
        onIncognito={(on) => (on ? setConfirm('incognito') : void run(() => actions.setSpacePrivate(space.id, false)))}
        onUnpin={(e) => void actions.pinExtensionToSpace(e.id, space.id, false)}
        onPin={(e) => void actions.pinExtensionToSpace(e.id, space.id, true)}
        onConfirm={() => void (confirm === 'reset' ? reset() : run(() => actions.setSpacePrivate(space.id, true)))}
        onCancelConfirm={() => setConfirm(null)}
        onOpenImport={() => void actions.openSettingsSection('spaces')}
        onEdit={() => {
          onClose()
          openSpaceEditor({ kind: 'edit', id: space.id })
        }}
      />
    </div>
  )
}
