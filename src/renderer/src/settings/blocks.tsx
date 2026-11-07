/** Settings blocks that aren't a single schema value: Spaces, panels, privacy tools, import/export, resets. */
import { useEffect, useRef, useState } from 'react'
import { normalizePanelUrl } from '../../../shared/panels'
import { SPACE_PALETTE, type Space, type PanelDef } from '../../../shared/model'
import type { Settings } from '../../../shared/settings'
import { IconCopy, IconDown, IconLock, IconPlus, IconTrash, IconUp } from '../icons'
import { ColorSwatches, TextField, Segmented, useFlash } from './controls'
import { changedShortcuts, resetSetting, useAsync } from './EntryControl'
import type { SectionId } from './registry'
import { ThemePreview } from './ThemePreview'
import { ExtensionsBlock } from './ExtensionsBlock'
import { ContrastConfirm, useContrastGuard } from './contrastGuard'
import { parseTheme } from '../../../shared/theme'
import { KIND_LABEL, groupBySite } from '../../../shared/permissions'
import { PERSONAL_PROFILE_ID, PROFILE_COLORS, type Profile } from '../../../shared/profiles'
import type { GoogleImportBrowser, GoogleImportResult, GoogleImportSource } from '../../../shared/googleImport'
import { GoogleImportRow } from './GoogleImportRow'

const api = () => window.browserAPI

function move<T>(list: T[], i: number, d: -1 | 1): T[] | null {
  const j = i + d
  if (j < 0 || j >= list.length) return null
  const next = list.slice()
  ;[next[i], next[j]] = [next[j]!, next[i]!]
  return next
}

/** Inline two-step confirm button (never window.confirm). */
function ConfirmButton({ label, prompt, confirmLabel, onConfirm, icon, danger, disabled }: { label: string; prompt: string; confirmLabel: string; onConfirm: () => void; icon?: boolean; danger?: boolean; disabled?: boolean }) {
  const [asking, setAsking] = useState(false)
  if (asking)
    return (
      <span className="st-confirm" role="group" aria-label={prompt}>
        <span className="st-note">{prompt}</span>
        <button
          type="button"
          className="btn btn-secondary st-small st-danger"
          autoFocus
          onClick={() => {
            setAsking(false)
            onConfirm()
          }}
        >
          {confirmLabel}
        </button>
        <button type="button" className="btn btn-ghost st-small" onClick={() => setAsking(false)}>
          Cancel
        </button>
      </span>
    )
  return icon ? (
    <button type="button" className="icon-btn" aria-label={label} title={label} disabled={disabled} onClick={() => setAsking(true)}>
      <IconTrash />
    </button>
  ) : (
    <button type="button" className={`btn btn-secondary st-small${danger ? ' st-danger' : ''}`} disabled={disabled} onClick={() => setAsking(true)}>
      {label}
    </button>
  )
}

// ── Spaces ──────────────────────────────────────────────────────────────────

function SpaceRow({ space, index, list }: { space: Space; index: number; list: Space[] }) {
  const [open, setOpen] = useState(false)
  const update = (patch: { name?: string; color?: string; icon?: string | null }) => void api().invoke('space:update', { spaceId: space.id, ...patch })
  const reorder = (d: -1 | 1) => {
    const next = move(list, index, d)
    if (next) void api().invoke('space:reorder', { spaceIds: next.map((s) => s.id) })
  }
  return (
    <div className="st-item">
      <div className="st-item-main">
        <input
          className="input st-emoji"
          defaultValue={space.icon ?? ''}
          key={space.icon ?? ''}
          aria-label={`${space.name} emoji`}
          placeholder="🙂"
          onBlur={(e) => {
            const v = Array.from(e.target.value.trim()).slice(0, 2).join('')
            if (v !== (space.icon ?? '')) update({ icon: v || null })
          }}
        />
        <TextField value={space.name} label={`Name of ${space.name}`} onChange={(v) => v.trim() && update({ name: v.trim() })} />
        {space.private && (
          <span className="st-badge">
            <IconLock />
            Private
          </span>
        )}
        <button type="button" className="st-dot" style={{ background: space.color }} aria-label={`Colour of ${space.name}`} aria-expanded={open} onClick={() => setOpen(!open)} />
        <button type="button" className="icon-btn" aria-label={`Move ${space.name} up`} disabled={index === 0} onClick={() => reorder(-1)}>
          <IconUp />
        </button>
        <button type="button" className="icon-btn" aria-label={`Move ${space.name} down`} disabled={index === list.length - 1} onClick={() => reorder(1)}>
          <IconDown />
        </button>
        <ConfirmButton icon label={`Delete ${space.name}`} prompt={`Delete ${space.name} and its tabs?`} confirmLabel="Delete" disabled={list.length <= 1} onConfirm={() => void api().invoke('space:delete', { spaceId: space.id })} />
      </div>
      {open && <ColorSwatches value={space.color} colors={SPACE_PALETTE} label={`Colour of ${space.name}`} onChange={(c) => update({ color: c })} />}
    </div>
  )
}

export function SpacesBlock({ spaces }: { spaces: Space[] }) {
  const list = spaces.filter((s) => s.kind !== 'inbox')
  const [name, setName] = useState('')
  const add = () => {
    const n = name.trim()
    if (!n) return
    void api().invoke('space:create', { name: n, color: SPACE_PALETTE[list.length % SPACE_PALETTE.length]! })
    setName('')
  }
  return (
    <div className="st-items">
      {list.map((s, i) => (
        <SpaceRow key={s.id} space={s} index={i} list={list} />
      ))}
      <form
        className="st-list-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input className="input st-text" value={name} placeholder="New Space name" aria-label="New Space name" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-secondary st-small" disabled={!name.trim()}>
          <IconPlus />
          Add Space
        </button>
      </form>
    </div>
  )
}

// ── Profiles ────────────────────────────────────────────────────────────────

export interface ProfilesViewProps {
  profiles: Profile[]
  spaces: Space[]
  onCreate(name: string, color: string): void
  onUpdate(id: string, patch: { name?: string; color?: string }): void
  onDelete(id: string, eraseData: boolean): void
  /** Import Google sign-in from Vivaldi / Chrome (omit to hide the row). */
  googleImport?: { sources: GoogleImportSource[]; onImport(profileId: string, browser: GoogleImportBrowser, sourceProfile: string): Promise<GoogleImportResult>; initial?: GoogleImportResult }
}

/** Presentational list of profiles (Settings > Spaces and the gallery). */
export function ProfilesView({ profiles, spaces, onCreate, onUpdate, onDelete, googleImport }: ProfilesViewProps) {
  const [name, setName] = useState('')
  const [colorOpen, setColorOpen] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [erase, setErase] = useState(false)
  const using = (id: string) => spaces.filter((s) => !s.private && (s.profileId ?? PERSONAL_PROFILE_ID) === id)
  const add = () => {
    const n = name.trim()
    if (!n) return
    onCreate(n, PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]!)
    setName('')
  }
  return (
    <div className="st-items">
      {profiles.map((p) => {
        const used = using(p.id)
        const locked = p.id === PERSONAL_PROFILE_ID || used.length > 0
        return (
          <div key={p.id} className="st-item">
            <div className="st-item-main">
              <button type="button" className="st-dot" style={{ background: p.color }} aria-label={`Colour of ${p.name}`} aria-expanded={colorOpen === p.id} onClick={() => setColorOpen(colorOpen === p.id ? null : p.id)} />
              <TextField value={p.name} label={`Name of profile ${p.name}`} onChange={(v) => v.trim() && onUpdate(p.id, { name: v.trim() })} />
              <span className="st-item-url st-dim" title={used.map((s) => s.name).join(', ')}>
                {used.length ? used.map((s) => s.name).join(', ') : 'No Spaces use this'}
              </span>
              <button type="button" className="icon-btn" aria-label={`Delete profile ${p.name}`} title={p.id === PERSONAL_PROFILE_ID ? 'Personal cannot be deleted' : used.length ? 'Move its Spaces to another profile first' : `Delete ${p.name}`} disabled={locked} onClick={() => { setDeleting(p.id); setErase(false) }}>
                <IconTrash />
              </button>
            </div>
            {googleImport && <GoogleImportRow profileName={p.name} sources={googleImport.sources} initialResult={googleImport.initial} onImport={(b, sp) => googleImport.onImport(p.id, b, sp)} />}
            {colorOpen === p.id && <ColorSwatches value={p.color} colors={[...PROFILE_COLORS]} label={`Colour of ${p.name}`} onChange={(c) => onUpdate(p.id, { color: c })} />}
            {deleting === p.id && (
              <div className="st-confirm" role="group" aria-label={`Delete ${p.name}`}>
                <span className="st-note">{`Delete the ${p.name} profile?`}</span>
                <label className="st-note">
                  <input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} /> Also erase its logins and site data
                </label>
                <button type="button" className="btn btn-secondary st-small st-danger" autoFocus onClick={() => { onDelete(p.id, erase); setDeleting(null) }}>
                  {erase ? 'Delete and erase' : 'Delete, keep data'}
                </button>
                <button type="button" className="btn btn-ghost st-small" onClick={() => setDeleting(null)}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )
      })}
      <form className="st-list-add" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input className="input st-text" value={name} placeholder="New profile name" aria-label="New profile name" maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-secondary st-small" disabled={!name.trim()}>
          <IconPlus />
          Add profile
        </button>
      </form>
    </div>
  )
}

export function ProfilesBlock({ profiles, spaces }: { profiles: Profile[]; spaces: Space[] }) {
  const [sources, setSources] = useState<GoogleImportSource[]>([])
  useEffect(() => {
    void api().invoke('googleImport:sources').then(setSources).catch(() => {})
  }, [])
  return (
    <ProfilesView
      profiles={profiles}
      spaces={spaces}
      onCreate={(name, color) => void api().invoke('profiles:create', { name, color })}
      onUpdate={(id, patch) => void api().invoke('profiles:update', { id, ...patch })}
      onDelete={(id, eraseData) => void api().invoke('profiles:delete', { id, eraseData })}
      googleImport={{ sources, onImport: (lumenProfileId, browser, sourceProfile) => api().invoke('googleImport:run', { browser, sourceProfile, lumenProfileId }) }}
    />
  )
}

// ── Right-panel web panels ──────────────────────────────────────────────────

export function PanelsBlock({ panels }: { panels: PanelDef[] }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const sorted = panels.slice().sort((a, b) => a.order - b.order)
  const add = () => {
    const u = normalizePanelUrl(url)
    if (!u) return setError('That does not look like a web address. Try something like example.com.')
    setError(null)
    void api().invoke('panels:add', { url: u, title: title.trim() || undefined })
    setUrl('')
    setTitle('')
  }
  return (
    <div className="st-items">
      {sorted.map((p, i) => (
        <div key={p.id} className="st-item">
          <div className="st-item-main">
            <TextField value={p.title} label={`Name of ${p.title}`} onChange={(v) => v.trim() && void api().invoke('panels:rename', { id: p.id, title: v.trim() })} />
            <span className="st-item-url st-dim" title={p.url}>
              {p.kind === 'music' ? 'Follows the Music panel setting' : p.url}
            </span>
            <button type="button" className="icon-btn" aria-label={`Move ${p.title} up`} disabled={i === 0} onClick={() => { const n = move(sorted, i, -1); if (n) void api().invoke('panels:reorder', { ids: n.map((x) => x.id) }) }}>
              <IconUp />
            </button>
            <button type="button" className="icon-btn" aria-label={`Move ${p.title} down`} disabled={i === sorted.length - 1} onClick={() => { const n = move(sorted, i, 1); if (n) void api().invoke('panels:reorder', { ids: n.map((x) => x.id) }) }}>
              <IconDown />
            </button>
            {p.kind === 'web' ? (
              <ConfirmButton icon label={`Remove ${p.title}`} prompt={`Remove ${p.title}?`} confirmLabel="Remove" onConfirm={() => void api().invoke('panels:remove', { id: p.id })} />
            ) : (
              <span className="st-spacer" />
            )}
          </div>
        </div>
      ))}
      <form
        className="st-list-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input className="input st-text" value={url} placeholder="Add a site, e.g. notion.so" aria-label="Panel web address" aria-invalid={error ? true : undefined} onChange={(e) => setUrl(e.target.value)} />
        <input className="input st-text st-short" value={title} placeholder="Name (optional)" aria-label="Panel name" onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn btn-secondary st-small" disabled={!url.trim()}>
          <IconPlus />
          Add
        </button>
      </form>
      {error && <span className="st-note st-note-error">{error}</span>}
    </div>
  )
}

// ── Privacy ─────────────────────────────────────────────────────────────────

export function AdblockStatus({ settings }: { settings: Settings }) {
  const s = useAsync(() => api().invoke('adblock:status'), [settings.privacy.adblock])
  let text = 'Checking…'
  if (!settings.privacy.adblock) text = 'Off. Ads and trackers are not being blocked.'
  else if (s) text = s.error ? `Not working: ${s.error}` : s.ready ? `On and ready. ${s.blockedTotal.toLocaleString()} blocked so far.` : 'Starting up. Filters are still loading.'
  return <p className="st-body">{text}</p>
}

export function PermissionsBlock() {
  const [rev, setRev] = useState(0)
  const list = useAsync(() => api().invoke('permissions:list'), [rev])
  const groups = groupBySite(list ?? [])
  const refresh = () => setRev((n) => n + 1)
  if (groups.length === 0)
    return <p className="st-body">No saved choices. Lumen asks before a site can use your camera, microphone, location, notifications or clipboard, and blocks anything you don't answer.</p>
  return (
    <div className="st-items">
      {groups.map((g) => (
        <div key={g.origin} className="st-item">
          <span className="st-item-url">{g.origin}</span>
          {g.items.map((p) => (
            <div key={p.permission} className="st-item-main">
              <span className="st-grow">{KIND_LABEL[p.permission]}</span>
              <Segmented
                value={p.decision}
                options={[
                  { value: 'allow', label: 'Allow' },
                  { value: 'deny', label: 'Block' },
                ]}
                label={`${KIND_LABEL[p.permission]} for ${g.origin}`}
                onChange={(v) => void api().invoke('permissions:set', { origin: p.origin, permission: p.permission, decision: v as 'allow' | 'deny' }).then(refresh)}
              />
              <button type="button" className="icon-btn" title="Remove" aria-label={`Remove ${KIND_LABEL[p.permission]} for ${g.origin}`} onClick={() => void api().invoke('permissions:remove', { origin: p.origin, permission: p.permission }).then(refresh)}>
                <IconTrash />
              </button>
            </div>
          ))}
        </div>
      ))}
      <div className="st-actions">
        <ConfirmButton label="Remove all" prompt="Forget every saved choice?" confirmLabel="Remove all" danger onConfirm={() => void api().invoke('permissions:clear').then(refresh)} />
      </div>
    </div>
  )
}

type Range = 'hour' | 'day' | 'week' | 'all'
const RANGES = [
  { value: 'hour', label: 'Last hour' },
  { value: 'day', label: 'Last day' },
  { value: 'week', label: 'Last week' },
  { value: 'all', label: 'All time' },
]

export function ClearDataBlock() {
  const [what, setWhat] = useState({ history: true, cookies: false, cache: true, archive: false })
  const [range, setRange] = useState<Range>('day')
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const picked = (Object.keys(what) as (keyof typeof what)[]).filter((k) => what[k])
  const run = async () => {
    setBusy(true)
    try {
      await api().invoke('data:clear', { ...what, range })
      const when = RANGES.find((r) => r.value === range)!.label.toLowerCase()
      setDone(`Done. Cleared ${picked.join(', ')} (${when}).`)
    } catch {
      setDone('Something went wrong, nothing was cleared.')
    } finally {
      setBusy(false)
    }
  }
  const row = (k: keyof typeof what, label: string, hint: string) => (
    <label className="st-check st-check-row" key={k}>
      <input type="checkbox" checked={what[k]} onChange={(e) => { setWhat({ ...what, [k]: e.target.checked }); setDone(null) }} />
      <span>
        {label} <span className="st-dim">{hint}</span>
      </span>
    </label>
  )
  return (
    <div className="st-clear">
      {row('history', 'History', 'visited pages')}
      {row('cookies', 'Cookies', 'you will be signed out of sites')}
      {row('cache', 'Cache', 'saved images and files')}
      {row('archive', 'Archive', 'tabs marked Done')}
      <Segmented value={range} options={RANGES} label="Time range" onChange={(v) => { setRange(v as Range); setDone(null) }} />
      <div className="st-actions">
        <ConfirmButton label="Clear data…" prompt="Clear the selected data?" confirmLabel="Clear" disabled={!picked.length || busy} onConfirm={() => void run()} />
        {done && (
          <span className="st-note" role="status">
            {done}
          </span>
        )}
      </div>
    </div>
  )
}

// ── Advanced ────────────────────────────────────────────────────────────────

export function ImportExportBlock() {
  const [exported, setExported] = useState<string | null>(null)
  const [incoming, setIncoming] = useState('')
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, flash] = useFlash()
  const file = useRef<HTMLInputElement>(null)

  const doExport = async () => setExported(await api().invoke('settings:export'))
  const copy = async () => {
    if (!exported) return
    try {
      await api().invoke('clipboard:writeText', { text: exported })
      flash()
    } catch {
      /* ignore */
    }
  }
  const doImport = async () => {
    const r = await api().invoke('settings:import', { json: incoming })
    setResult(r.ok ? { ok: true, text: 'Imported. Your settings are updated.' } : { ok: false, text: r.error ?? 'Those settings could not be imported.' })
  }
  const readFile = (f: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      setIncoming(String(reader.result ?? ''))
      setResult(null)
    }
    reader.onerror = () => setResult({ ok: false, text: 'That file could not be read.' })
    reader.readAsText(f)
  }
  return (
    <div className="st-ie">
      <div className="st-actions">
        <button type="button" className="btn btn-secondary st-small" onClick={() => void doExport()}>
          Export settings
        </button>
        {exported && (
          <button type="button" className="btn btn-ghost st-small" onClick={() => void copy()}>
            <IconCopy />
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </div>
      {exported && <textarea className="input st-css" readOnly value={exported} rows={8} aria-label="Exported settings JSON" onFocus={(e) => e.currentTarget.select()} />}
      <div className="st-actions">
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
        <button type="button" className="btn btn-secondary st-small" onClick={() => file.current?.click()}>
          Choose a file…
        </button>
        <span className="st-dim">or paste JSON below</span>
      </div>
      <textarea className="input st-css" value={incoming} rows={5} placeholder='{ "version": 4, … }' aria-label="Settings JSON to import" onChange={(e) => { setIncoming(e.target.value); setResult(null) }} />
      <div className="st-actions">
        <button type="button" className="btn btn-primary st-small" disabled={!incoming.trim()} onClick={() => void doImport()}>
          Import
        </button>
        {result && (
          <span className={`st-note${result.ok ? '' : ' st-note-error'}`} role={result.ok ? 'status' : 'alert'}>
            {result.text}
          </span>
        )}
      </div>
    </div>
  )
}

/** Theme editor: live light + dark preview with contrast readout, export, import and reset. */
export function ThemeBlock({ settings }: { settings: Settings }) {
  const a = settings.appearance
  const stamp = JSON.stringify([a.colors, a.accent, a.radius, a.font, a.theme])
  const [name, setName] = useState('My theme')
  const [exported, setExported] = useState<string | null>(null)
  const [incoming, setIncoming] = useState('')
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, flash] = useFlash()
  const file = useRef<HTMLInputElement>(null)

  const doExport = async () => setExported(await api().invoke('theme:export', { name }))
  const copy = async () => {
    if (!exported) return
    try {
      await api().invoke('clipboard:writeText', { text: exported })
      flash()
    } catch {
      /* ignore */
    }
  }
  const contrast = useContrastGuard()
  const tryImport = () => {
    const parsed = parseTheme(incoming)
    // Invalid files go straight to main, which reports the error; valid ones are contrast-checked first.
    if (parsed.ok) contrast.guard(parsed.theme.colors, () => void doImport())
    else void doImport()
  }
  const doImport = async () => {
    const r = await api().invoke('theme:import', { json: incoming })
    setResult(r.ok ? { ok: true, text: `Applied “${r.name ?? 'theme'}”.` } : { ok: false, text: r.error ?? 'That theme could not be applied.' })
    if (r.ok) setIncoming('')
  }
  const readFile = (f: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      setIncoming(String(reader.result ?? ''))
      setResult(null)
    }
    reader.onerror = () => setResult({ ok: false, text: 'That file could not be read.' })
    reader.readAsText(f)
  }
  return (
    <div className="st-theme">
      <ThemePreview stamp={stamp} />
      <span className="st-dim">Accent, window and card colours, radius, glass and fonts below all change this preview as you edit them.</span>
      <div className="st-ie">
        <div className="st-actions">
          <TextField value={name} label="Theme name" placeholder="My theme" maxLength={60} onChange={setName} />
          <button type="button" className="btn btn-secondary st-small" onClick={() => void doExport()}>
            Export theme
          </button>
          {exported && (
            <button type="button" className="btn btn-ghost st-small" onClick={() => void copy()}>
              <IconCopy />
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
        {exported && <textarea className="input st-css" readOnly value={exported} rows={8} aria-label="Exported theme JSON" onFocus={(e) => e.currentTarget.select()} />}
        <div className="st-actions">
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          <button type="button" className="btn btn-secondary st-small" onClick={() => file.current?.click()}>
            Choose a theme file…
          </button>
          <span className="st-dim">or paste theme JSON below</span>
        </div>
        <textarea
          className="input st-css"
          value={incoming}
          rows={4}
          placeholder='{ "format": "lumen-theme", … }'
          aria-label="Theme JSON to import"
          onChange={(e) => {
            setIncoming(e.target.value)
            setResult(null)
          }}
        />
        <div className="st-actions">
          <button type="button" className="btn btn-primary st-small" disabled={!incoming.trim()} onClick={tryImport}>
            Apply theme
          </button>
          <ConfirmButton label="Reset theme…" prompt="Put colours, radius, glass and fonts back to the defaults?" confirmLabel="Reset theme" onConfirm={() => void api().invoke('theme:reset')} />
          {result && (
            <span className={`st-note${result.ok ? '' : ' st-note-error'}`} role={result.ok ? 'status' : 'alert'}>
              {result.text}
            </span>
          )}
        </div>
        {contrast.pending && <ContrastConfirm issues={contrast.pending.issues} confirmLabel="Apply anyway" onConfirm={contrast.confirm} onCancel={contrast.cancel} />}
      </div>
    </div>
  )
}

/** Settings -> General: make Lumen the default browser (installed app only), reporting what macOS actually did. */
export function DefaultBrowserBlock() {
  const [state, setState] = useState<{ available: boolean; isDefault: boolean } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    void api().invoke('onboarding:info').then((i) => setState(i.defaultBrowser))
  }, [])
  if (!state) return null
  if (state.isDefault) return <span className="st-dim" data-testid="default-browser-status">Lumen is your default browser.</span>
  if (!state.available) return <span className="st-dim" data-testid="default-browser-status">Only the installed app can be your default browser.</span>
  return (
    <div className="st-actions">
      <button
        type="button"
        className="btn btn-secondary st-small"
        data-testid="default-browser-set"
        onClick={() =>
          void api()
            .invoke('onboarding:setDefaultBrowser')
            .then((r) => {
              setMessage(r.message)
              setState((s) => (s ? { ...s, isDefault: r.isDefault } : s))
            })
        }
      >
        Set as default browser
      </button>
      {message && (
        <span className="st-note" role="status">
          {message}
        </span>
      )}
    </div>
  )
}

export function ResetAllBlock() {
  return (
    <ConfirmButton label="Reset all settings…" prompt="Return every setting to its default?" confirmLabel="Reset all" onConfirm={() => resetSetting()} />
  )
}

export function ShortcutsResetBlock({ settings }: { settings: Settings }) {
  const changed = Object.keys(changedShortcuts(settings)).length
  return (
    <div className="st-actions">
      <ConfirmButton label="Reset all shortcuts…" prompt="Restore every shortcut to its default?" confirmLabel="Reset shortcuts" disabled={!changed} onConfirm={() => void api().invoke('settings:set', { patch: { shortcuts: changedShortcuts(settings) } })} />
      <span className="st-dim">{changed ? `${changed} changed` : 'All shortcuts are at their defaults'}</span>
    </div>
  )
}

export function SectionBlock({ section, settings, spaces, panels, profiles }: { section: SectionId; settings: Settings; spaces: Space[]; panels: PanelDef[]; profiles: Profile[] }) {
  switch (section) {
    case 'profiles':
      return <ProfilesBlock profiles={profiles} spaces={spaces} />
    case 'spaces':
      return <SpacesBlock spaces={spaces} />
    case 'panels':
      return <PanelsBlock panels={panels} />
    case 'adblockStatus':
      return <AdblockStatus settings={settings} />
    case 'permissions':
      return <PermissionsBlock />
    case 'clearData':
      return <ClearDataBlock />
    case 'importExport':
      return <ImportExportBlock />
    case 'defaultBrowser':
      return <DefaultBrowserBlock />
    case 'resetAll':
      return <ResetAllBlock />
    case 'shortcutsReset':
      return <ShortcutsResetBlock settings={settings} />
    case 'theme':
      return <ThemeBlock settings={settings} />
    case 'extensions':
      return <ExtensionsBlock />
  }
}
