/** Settings > Profiles: "Import Google sign-in" for one Lumen profile (pick Vivaldi/Chrome + its profile, then Import). */
import { useState } from 'react'
import type { GoogleImportResult, GoogleImportSource } from '../../../shared/googleImport'
import { Select } from './controls'

export interface GoogleImportRowProps {
  profileName: string
  sources: GoogleImportSource[]
  onImport(browser: GoogleImportSource['id'], sourceProfile: string, scope: 'google' | 'all'): Promise<GoogleImportResult>
  /** Gallery only: show a finished result without running anything. */
  initialResult?: GoogleImportResult
}

export function resultText(r: GoogleImportResult): string {
  if (!r.ok) return r.error ?? 'Import failed.'
  return r.email ? `Signed in as ${r.email} (${r.imported} cookies)` : `Imported ${r.imported} sign-in cookies`
}

export function GoogleImportRow({ profileName, sources, onImport, initialResult }: GoogleImportRowProps) {
  const [browser, setBrowser] = useState<GoogleImportSource['id']>(sources[0]?.id ?? 'vivaldi')
  const [profile, setProfile] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<GoogleImportResult | null>(initialResult ?? null)
  const source = sources.find((s) => s.id === browser) ?? sources[0]
  if (!source) {
    return (
      <div className="st-item-main st-google-import">
        <span className="st-note">No Vivaldi or Chrome profile found to import Google sign-in from.</span>
      </div>
    )
  }
  const sourceProfile = profile && source.profiles.some((p) => p.id === profile) ? profile : source.profiles[0]!.id
  const run = (scope: 'google' | 'all') => {
    setBusy(true)
    setResult(null)
    void onImport(source.id, sourceProfile, scope)
      .then(setResult)
      .catch(() => setResult({ ok: false, imported: 0, error: 'Import failed.' }))
      .finally(() => setBusy(false))
  }
  return (
    <div className="st-item-main st-google-import" role="group" aria-label={`Import Google sign-in into ${profileName}`}>
      <span className="st-label">Import sign-ins</span>
      <Select
        value={source.id}
        label={`Import Google sign-in into ${profileName} from`}
        options={sources.map((s) => ({ value: s.id, label: s.name }))}
        onChange={(v) => {
          setBrowser(v as GoogleImportSource['id'])
          setProfile(null)
        }}
      />
      <Select
        value={sourceProfile}
        label={`${source.name} profile`}
        options={source.profiles.map((p) => ({ value: p.id, label: p.email ? `${p.name} (${p.email})` : p.name }))}
        onChange={setProfile}
      />
      <button type="button" className="btn btn-secondary st-small" disabled={busy} onClick={() => run('all')} data-testid="import-all" title="Copies your sign-in cookies for every site (GitHub, Outlook, school sites…)">
        {busy ? 'Importing…' : 'All sites'}
      </button>
      <button type="button" className="btn btn-secondary st-small" disabled={busy} onClick={() => run('google')} data-testid="import-google">
        Google only
      </button>
      {result && (
        <span className={`st-note${result.ok ? '' : ' st-note-error'}`} role="status">
          {resultText(result)}
        </span>
      )}
    </div>
  )
}
