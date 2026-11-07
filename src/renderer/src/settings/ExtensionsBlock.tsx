/** Settings -> Extensions: profile selector, installed list, Add from Chrome Web Store, updates. */
import { useCallback, useEffect, useState } from 'react'
import { MAX_PINNED_EXTENSIONS, type ExtensionInfo, type InstallPreview } from '../../../shared/extensions'
import type { Profile } from '../../../shared/profiles'
import { PermissionCard } from '../extensions/PermissionCard'
import { PIN_LIMIT_MESSAGE } from '../extensions/ExtensionsPopover'
import { ExtBadge, ExtensionIcon } from '../extensions/parts'
import { IconPin, IconTrash } from '../icons'
import { Select, Toggle } from './controls'

const PRIVATE_COPY = "Private Spaces use a temporary session that Chrome extensions can't run in yet, so this may have no effect."

function RemoveButton({ name, onConfirm }: { name: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  if (asking)
    return (
      <span className="st-confirm" role="group" aria-label={`Remove ${name}?`}>
        <span className="st-note">Remove {name}?</span>
        <button
          type="button"
          className="btn btn-secondary st-small st-danger"
          autoFocus
          data-testid="ext-remove-confirm"
          onClick={() => {
            setAsking(false)
            onConfirm()
          }}
        >
          Remove
        </button>
        <button type="button" className="btn btn-secondary st-small" onClick={() => setAsking(false)}>
          Keep
        </button>
      </span>
    )
  return (
    <button type="button" className="icon-btn" aria-label={`Remove ${name}`} title={`Remove ${name}`} data-testid="ext-remove" onClick={() => setAsking(true)}>
      <IconTrash />
    </button>
  )
}

function ExtensionItem({
  ext,
  onEnable,
  onPin,
  onAllowPrivate,
  onRemove,
}: {
  ext: ExtensionInfo
  onEnable: (v: boolean) => void
  onPin: () => void
  onAllowPrivate: (v: boolean) => void
  onRemove: () => void
}) {
  const [details, setDetails] = useState(false)
  return (
    <div className="st-item" data-testid="ext-item" data-ext-id={ext.id}>
      <div className="st-item-main">
        <ExtensionIcon name={ext.name} icon={ext.icon} />
        <span className="st-label" data-testid="ext-item-name">
          {ext.name}
        </span>
        <ExtBadge ext={ext} />
        <span className="st-item-url st-dim tnum">v{ext.version}</span>
        <Toggle checked={ext.enabled && !ext.blockedReason} disabled={!!ext.blockedReason} label={`${ext.name} enabled`} onChange={onEnable} />
        <button
          type="button"
          className={`icon-btn${ext.pinned ? ' is-on' : ''}`}
          aria-pressed={ext.pinned}
          aria-label={ext.pinned ? `Unpin ${ext.name}` : `Pin ${ext.name}`}
          title={ext.pinned ? 'Unpin from the sidebar' : 'Pin to the sidebar'}
          data-testid="ext-item-pin"
          onClick={onPin}
        >
          <IconPin />
        </button>
        <button type="button" className="btn btn-secondary st-small" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
          Details
        </button>
        <RemoveButton name={ext.name} onConfirm={onRemove} />
      </div>
      {ext.blockedReason && (
        <p className="st-note st-ext-blocked" data-testid="ext-item-blocked">
          {ext.blockedReason}
        </p>
      )}
      {details && (
        <div className="st-ext-details" data-testid="ext-details">
          <div className="st-label">Can do</div>
          <ul className="st-ext-perms">
            {ext.permissions.length === 0 && <li>Nothing beyond running on its own</li>}
            {ext.permissions.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <label className="st-ext-private">
            <span>
              <span className="st-label">Allow in private</span>
              <span className="st-desc">{PRIVATE_COPY}</span>
            </span>
            <Toggle checked={ext.allowPrivate} label={`Allow ${ext.name} in private`} onChange={onAllowPrivate} />
          </label>
        </div>
      )}
    </div>
  )
}

export interface ExtensionsPanelProps {
  profiles: Profile[]
  profileId: string
  onProfile: (id: string) => void
  list: ExtensionInfo[]
  note?: string | null
  onEnable: (ext: ExtensionInfo, v: boolean) => void
  onPin: (ext: ExtensionInfo) => void
  onAllowPrivate: (ext: ExtensionInfo, v: boolean) => void
  onRemove: (ext: ExtensionInfo) => void
  input: string
  onInput: (v: string) => void
  onPreview: () => void
  previewing?: boolean
  addError?: string | null
  preview: InstallPreview | null
  installing?: boolean
  onInstall: () => void
  onCancelPreview: () => void
  checking?: boolean
  updateResult?: string | null
  onCheckUpdates: () => void
}

/** Controlled view (the gallery renders it with fixed props). */
export function ExtensionsPanel(p: ExtensionsPanelProps) {
  return (
    <div className="st-items" data-testid="ext-settings">
      {p.profiles.length > 1 && (
        <div className="st-ext-profile">
          <span className="st-label">Profile</span>
          <Select value={p.profileId} label="Profile" options={p.profiles.map((x) => ({ value: x.id, label: x.name }))} onChange={p.onProfile} />
        </div>
      )}
      {p.list.length === 0 && <p className="st-note">No extensions installed for this profile.</p>}
      {p.list.map((ext) => (
        <ExtensionItem
          key={ext.id}
          ext={ext}
          onEnable={(v) => p.onEnable(ext, v)}
          onPin={() => p.onPin(ext)}
          onAllowPrivate={(v) => p.onAllowPrivate(ext, v)}
          onRemove={() => p.onRemove(ext)}
        />
      ))}
      {p.note && (
        <p className="st-note" role="status" data-testid="ext-note">
          {p.note}
        </p>
      )}
      <form
        className="st-list-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (p.input.trim()) p.onPreview()
        }}
      >
        <input
          className="input st-text"
          value={p.input}
          placeholder="Paste a Chrome Web Store link or extension id"
          aria-label="Chrome Web Store link or extension id"
          data-testid="ext-add-input"
          aria-invalid={p.addError ? true : undefined}
          onChange={(e) => p.onInput(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary st-small" disabled={!p.input.trim() || p.previewing} data-testid="ext-add-go">
          Add from Chrome Web Store
        </button>
      </form>
      {p.addError && (
        <span className="st-note st-note-error" role="alert" data-testid="ext-add-error">
          {p.addError}
        </span>
      )}
      {p.preview && (
        <PermissionCard
          name={p.preview.name}
          icon={p.preview.icon}
          version={p.preview.version}
          permissions={p.preview.permissions}
          kind="install"
          blockedReason={p.preview.blockedReason}
          busy={p.installing}
          onConfirm={p.onInstall}
          onCancel={p.onCancelPreview}
        />
      )}
      <div className="st-actions">
        <button type="button" className="btn btn-secondary st-small" disabled={p.checking} onClick={p.onCheckUpdates} data-testid="ext-check-updates">
          {p.checking ? 'Checking…' : 'Check for updates'}
        </button>
        {p.updateResult && (
          <span className="st-dim" role="status">
            {p.updateResult}
          </span>
        )}
      </div>
    </div>
  )
}

/** Wired to main: lists the chosen profile's extensions and follows 'extensions:update'. */
export function ExtensionsBlock() {
  const api = window.browserAPI
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [profileId, setProfileId] = useState<string | null>(null)
  const [list, setList] = useState<ExtensionInfo[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<InstallPreview | null>(null)
  const [installing, setInstalling] = useState(false)
  const [checking, setChecking] = useState(false)
  const [updateResult, setUpdateResult] = useState<string | null>(null)

  useEffect(() => {
    void api.invoke('profiles:list').then(setProfiles).catch(() => {})
  }, [api])
  // No choice yet: main answers for the active Space's profile.
  const current = profileId ?? list[0]?.profileId ?? profiles[0]?.id ?? undefined

  const refresh = useCallback(() => {
    void api
      .invoke('extensions:list', profileId ? { profileId } : {})
      .then(setList)
      .catch(() => setList([]))
  }, [api, profileId])
  useEffect(() => {
    refresh()
    return api.on('extensions:update', (u) => {
      if (!profileId || u.profileId === profileId) setList(u.extensions)
    })
  }, [api, profileId, refresh])

  const base = current ? { profileId: current } : {}
  return (
    <ExtensionsPanel
      profiles={profiles}
      profileId={current ?? ''}
      onProfile={(id) => {
        setProfileId(id)
        setPreview(null)
        setNote(null)
      }}
      list={list}
      note={note}
      onEnable={(ext, enabled) => void api.invoke('extensions:setEnabled', { id: ext.id, enabled, ...base })}
      onPin={(ext) => {
        if (!ext.pinned && list.filter((e) => e.pinned).length >= MAX_PINNED_EXTENSIONS) return setNote(PIN_LIMIT_MESSAGE)
        setNote(null)
        void api.invoke('extensions:setPinned', { id: ext.id, pinned: !ext.pinned, ...base }).then((r) => {
          if (!r.ok) setNote(r.error || PIN_LIMIT_MESSAGE)
        })
      }}
      onAllowPrivate={(ext, allow) => void api.invoke('extensions:setAllowPrivate', { id: ext.id, allow, ...base })}
      onRemove={(ext) => void api.invoke('extensions:uninstall', { id: ext.id, ...base })}
      input={input}
      onInput={(v) => {
        setInput(v)
        setAddError(null)
      }}
      previewing={previewing}
      addError={addError}
      onPreview={() => {
        setPreviewing(true)
        setAddError(null)
        setPreview(null)
        void api
          .invoke('extensions:installPreview', { input: input.trim(), ...base })
          .then((r) => (r.ok ? setPreview(r.preview) : setAddError(r.error)))
          .catch(() => setAddError("Couldn't reach the extensions service. Try again in a moment."))
          .finally(() => setPreviewing(false))
      }}
      preview={preview}
      installing={installing}
      onInstall={() => {
        if (!preview) return
        setInstalling(true)
        void api
          .invoke('extensions:install', { id: preview.id, ...base })
          .then((r) => {
            if (r.ok) {
              setPreview(null)
              setInput('')
              refresh()
            } else setAddError(r.error ?? "Couldn't install that extension.")
          })
          .catch(() => setAddError("Couldn't install that extension."))
          .finally(() => setInstalling(false))
      }}
      onCancelPreview={() => setPreview(null)}
      checking={checking}
      updateResult={updateResult}
      onCheckUpdates={() => {
        setChecking(true)
        setUpdateResult(null)
        void api
          .invoke('extensions:checkUpdates')
          .then((r) => setUpdateResult(r.updated ? `Updated ${r.updated} extension${r.updated === 1 ? '' : 's'}.` : 'Everything is up to date.'))
          .catch(() => setUpdateResult("Couldn't check for updates."))
          .finally(() => setChecking(false))
      }}
    />
  )
}
