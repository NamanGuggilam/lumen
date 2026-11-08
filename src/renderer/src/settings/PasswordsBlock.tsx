/**
 * Settings → Passwords: import from Vivaldi / Chrome or a CSV export, saved logins (site + username; Show and Copy
 * ask for Touch ID first), add one by hand, and the sites you said Never to. Passwords reach this page only after
 * a reveal the owner confirmed.
 */
import { useMemo, useState } from 'react'
import type { GoogleImportSource } from '../../../shared/googleImport'
import { loginSite, type PasswordImportResult, type PasswordsListing } from '../../../shared/passwords'
import { IconCopy, IconEye, IconEyeOff, IconPlus, IconTrash } from '../icons'
import { Select } from './controls'
import { useAsync } from './EntryControl'

const api = () => window.browserAPI

export function importText(r: PasswordImportResult): string {
  if (!r.ok) return r.error ?? 'Import failed.'
  const parts = [`${r.added} added`]
  if (r.updated) parts.push(`${r.updated} updated`)
  if (r.skipped) parts.push(`${r.skipped} already saved or unreadable`)
  if (r.never) parts.push(`${r.never} never-save sites`)
  return `Imported: ${parts.join(', ')}.${r.trashed ? ' The CSV file is in the Trash.' : ''}`
}

function ImportRow({ sources, onDone }: { sources: GoogleImportSource[]; onDone: () => void }) {
  const [browser, setBrowser] = useState<GoogleImportSource['id'] | null>(null)
  const [profile, setProfile] = useState<string | null>(null)
  const [trash, setTrash] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const source = sources.find((s) => s.id === browser) ?? sources[0]
  const sourceProfile = source && profile && source.profiles.some((p) => p.id === profile) ? profile : source?.profiles[0]?.id
  const run = (p: Promise<PasswordImportResult | null>) => {
    setBusy(true)
    setResult(null)
    void p
      .then((r) => {
        if (r) setResult(importText(r))
        onDone()
      })
      .catch(() => setResult('Import failed.'))
      .finally(() => setBusy(false))
  }
  return (
    <div className="st-item" data-testid="passwords-import">
      <div className="st-item-main">
        <span className="st-grow">Import passwords</span>
        {source && sourceProfile && (
          <>
            <Select value={source.id} label="Import passwords from" options={sources.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => (setBrowser(v as GoogleImportSource['id']), setProfile(null))} />
            {source.profiles.length > 1 && <Select value={sourceProfile} label={`${source.name} profile`} options={source.profiles.map((p) => ({ value: p.id, label: p.name }))} onChange={setProfile} />}
            <button type="button" className="btn btn-secondary st-small" disabled={busy} data-testid="passwords-import-browser" title="macOS asks you to allow reading the browser's key" onClick={() => run(api().invoke('passwords:importBrowser', { browser: source.id, sourceProfile }))}>
              {busy ? 'Importing…' : `From ${source.name}`}
            </button>
          </>
        )}
        <button type="button" className="btn btn-secondary st-small" disabled={busy} data-testid="passwords-import-csv" onClick={() => run(api().invoke('passwords:importCsv', { trash }))}>
          From a CSV file…
        </button>
      </div>
      <label className="st-item-main st-note">
        <input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} />
        <span>Move the CSV file to the Trash after importing (it holds your passwords in plain text)</span>
      </label>
      {result && (
        <span className="st-note" role="status" data-testid="passwords-import-result">
          {result}
        </span>
      )}
    </div>
  )
}

function LoginRow({ id, site, username, onChange }: { id: string; site: string; username: string; onChange: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  return (
    <div className="st-item-main st-login" data-testid="password-row">
      <span className="st-item-url st-login-site">{site}</span>
      <span className="st-login-user">{username || '(no username)'}</span>
      <span className="st-login-pw" aria-live="polite">
        {shown ?? note ?? '••••••••'}
      </span>
      <button
        type="button"
        className="icon-btn"
        title={shown ? 'Hide' : 'Show'}
        aria-label={`${shown ? 'Hide' : 'Show'} password for ${username} on ${site}`}
        onClick={() => {
          if (shown) return setShown(null)
          void api().invoke('passwords:reveal', { id }).then((p) => (p === null ? setNote('Not confirmed') : setShown(p)))
        }}
      >
        {shown ? <IconEyeOff /> : <IconEye />}
      </button>
      <button type="button" className="icon-btn" title="Copy password" aria-label={`Copy password for ${username} on ${site}`} onClick={() => void api().invoke('passwords:copy', { id }).then((ok) => setNote(ok ? 'Copied for 1 min' : 'Not confirmed'))}>
        <IconCopy />
      </button>
      {asking ? (
        <button type="button" className="btn btn-secondary st-small st-danger" autoFocus onBlur={() => setAsking(false)} onClick={() => void api().invoke('passwords:remove', { id }).then(onChange)}>
          Delete
        </button>
      ) : (
        <button type="button" className="icon-btn" title="Delete" aria-label={`Delete password for ${username} on ${site}`} onClick={() => setAsking(true)}>
          <IconTrash />
        </button>
      )}
    </div>
  )
}

function AddLogin({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!open)
    return (
      <button type="button" className="btn btn-secondary st-small" onClick={() => setOpen(true)}>
        <IconPlus /> Add password
      </button>
    )
  return (
    <form
      className="st-item-main st-list-add"
      onSubmit={(e) => {
        e.preventDefault()
        void api()
          .invoke('passwords:add', { url: /^https?:\/\//i.test(url) ? url : `https://${url}`, username, password })
          .then((r) => {
            if (!r.ok) return setError(r.error ?? 'Could not save.')
            setOpen(false)
            setUrl('')
            setUsername('')
            setPassword('')
            setError(null)
            onDone()
          })
      }}
    >
      <input className="st-text" placeholder="Website" aria-label="Website" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
      <input className="st-text" placeholder="Username" aria-label="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
      <input className="st-text" type="password" placeholder="Password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit" className="btn btn-primary st-small" disabled={!url || !password}>
        Save
      </button>
      {error && <span className="st-note">{error}</span>}
    </form>
  )
}

export function PasswordsBlock() {
  const [rev, setRev] = useState(0)
  const [query, setQuery] = useState('')
  const refresh = () => setRev((n) => n + 1)
  const list = useAsync<PasswordsListing>(() => api().invoke('passwords:list'), [rev])
  const sources = useAsync<GoogleImportSource[]>(() => api().invoke('passwords:sources'), [])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = list?.logins ?? []
    return q ? all.filter((l) => l.origin.includes(q) || l.username.toLowerCase().includes(q)) : all
  }, [list, query])
  if (list && !list.available) return <p className="st-body">Secure storage (the macOS Keychain) is not available, so Lumen cannot save passwords.</p>
  return (
    <div className="st-items" data-testid="passwords-block">
      <ImportRow sources={sources ?? []} onDone={refresh} />
      <div className="st-item-main">
        <input className="st-text" type="search" placeholder={`Search ${list?.logins.length ?? 0} saved passwords`} aria-label="Search saved passwords" value={query} onChange={(e) => setQuery(e.target.value)} />
        <AddLogin onDone={refresh} />
      </div>
      {list && list.logins.length === 0 && <p className="st-body">No saved passwords yet. Import them above, or sign in to a site and choose Save.</p>}
      {shown.map((l) => (
        <LoginRow key={l.id} id={l.id} site={loginSite(l.origin)} username={l.username} onChange={refresh} />
      ))}
      {!!list?.never.length && (
        <div className="st-item">
          <span className="st-note">Never saved for</span>
          {list.never.map((o) => (
            <div key={o} className="st-item-main">
              <span className="st-item-url">{loginSite(o)}</span>
              <button type="button" className="icon-btn" title="Remove" aria-label={`Allow saving for ${loginSite(o)} again`} onClick={() => void api().invoke('passwords:never', { origin: o, on: false }).then(refresh)}>
                <IconTrash />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
