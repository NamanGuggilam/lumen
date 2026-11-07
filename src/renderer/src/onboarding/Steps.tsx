/**
 * Onboarding steps: presentational (props in, callbacks out) so the gallery can render them
 * in light and dark without a running app. All state lives in OnboardingApp.
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { SPACE_PALETTE, type Space } from '../../../shared/model'
import type { BrowserId, ChromeImportResult, DefaultBrowserResult, ImportSource } from '../../../shared/onboarding'
import { IconCheck, IconClose, IconPlus } from '../icons'

export const MUSIC_CHOICES = [
  { id: 'spotify', label: 'Spotify' },
  { id: 'youtube-music', label: 'YouTube Music' },
  { id: 'apple-music', label: 'Apple Music' },
  { id: 'soundcloud', label: 'SoundCloud' },
] as const
export type MusicChoice = (typeof MUSIC_CHOICES)[number]['id']

export function StepShell(props: {
  index: number
  total: number
  title: string
  subtitle: string
  children: ReactNode
  primaryLabel: string
  primaryBusy?: boolean
  onPrimary: () => void
  onSkip: () => void
  skipLabel?: string
}) {
  return (
    <section className="ob-step" aria-labelledby="ob-title">
      <div className="ob-dots" role="img" aria-label={`Step ${props.index + 1} of ${props.total}`}>
        {Array.from({ length: props.total }, (_, i) => (
          <i key={i} className={i === props.index ? 'is-current' : i < props.index ? 'is-done' : ''} />
        ))}
      </div>
      <h1 id="ob-title" className="ob-title serif">
        {props.title}
      </h1>
      <p className="ob-sub">{props.subtitle}</p>
      <div className="ob-body">{props.children}</div>
      <div className="ob-actions">
        <button type="button" className="btn btn-ghost" onClick={props.onSkip}>
          {props.skipLabel ?? 'Skip'}
        </button>
        <button type="button" className="btn btn-primary" disabled={props.primaryBusy} onClick={props.onPrimary} data-primary>
          {props.primaryLabel}
        </button>
      </div>
      <p className="ob-hint">
        <kbd>Enter</kbd> to continue, <kbd>Esc</kbd> to skip
      </p>
    </section>
  )
}

export function NameStep({ name, onName }: { name: string; onName: (v: string) => void }) {
  return (
    <input
      className="ob-input"
      autoFocus
      aria-label="Your name"
      placeholder="Your name"
      maxLength={60}
      value={name}
      onChange={(e) => onName(e.target.value)}
    />
  )
}

export interface ImportState {
  /** Installed browsers with something to import (Vivaldi first). */
  sources: ImportSource[]
  browser: BrowserId | null
  profileId: string
  bookmarks: boolean
  history: boolean
  /** Also bring Vivaldi Trash bookmarks, into an "Imported from Vivaldi" folder. Off unless ticked. */
  includeTrash: boolean
  phase: 'idle' | 'running' | 'done'
  result: ChromeImportResult | null
}

export function importSummary(r: ChromeImportResult): string {
  const parts: string[] = []
  if (r.bookmarks > 0) parts.push(`${r.bookmarks.toLocaleString()} bookmark${r.bookmarks === 1 ? '' : 's'}${r.folders ? ` in ${r.folders.toLocaleString()} folder${r.folders === 1 ? '' : 's'}` : ''}`)
  if (r.history > 0) parts.push(`${r.history.toLocaleString()} history entr${r.history === 1 ? 'y' : 'ies'}`)
  return parts.length ? `Imported ${parts.join(' and ')}.` : 'Nothing to import from that profile.'
}

export function ImportStep(props: { state: ImportState; onChange: (patch: Partial<ImportState>) => void }) {
  const s = props.state
  const source = s.sources.find((b) => b.id === s.browser)
  if (!source)
    return (
      <p className="ob-note" role="status">
        No Vivaldi, Chrome, Brave or Edge profile was found here, so there&rsquo;s nothing to import. You can skip this.
      </p>
    )
  const busy = s.phase === 'running'
  const locked = busy || s.phase === 'done'
  const profiles = source.profiles
  const trash = source.id === 'vivaldi' ? (profiles.find((p) => p.id === s.profileId)?.trashBookmarks ?? 0) : 0
  return (
    <div className="ob-stack">
      {s.sources.length > 1 && (
        <label className="ob-field">
          <span className="ob-label">Browser</span>
          <select
            className="ob-input"
            value={source.id}
            disabled={locked}
            onChange={(e) => {
              const next = s.sources.find((b) => b.id === e.target.value)
              props.onChange({ browser: next?.id ?? null, profileId: next?.profiles[0]?.id ?? '' })
            }}
          >
            {s.sources.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {s.sources.length === 1 && <p className="ob-note">From {source.name}.</p>}
      {profiles.length > 1 && (
        <label className="ob-field">
          <span className="ob-label">Profile</span>
          <select className="ob-input" value={s.profileId} disabled={locked} onChange={(e) => props.onChange({ profileId: e.target.value })}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name === p.id ? p.id : `${p.name} (${p.id})`}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="ob-check">
        <input type="checkbox" checked={s.bookmarks} disabled={busy || s.phase === 'done'} onChange={(e) => props.onChange({ bookmarks: e.target.checked })} />
        <span>Bookmarks</span>
      </label>
      {trash > 0 && s.bookmarks && (
        <label className="ob-check">
          <input type="checkbox" checked={s.includeTrash} disabled={locked} onChange={(e) => props.onChange({ includeTrash: e.target.checked })} />
          <span>
            Also bring {trash.toLocaleString()} bookmark{trash === 1 ? '' : 's'} from {source.name}&rsquo;s Trash, into an &ldquo;Imported from Vivaldi&rdquo; folder
          </span>
        </label>
      )}
      <label className="ob-check">
        <input type="checkbox" checked={s.history} disabled={busy || s.phase === 'done'} onChange={(e) => props.onChange({ history: e.target.checked })} />
        <span>History</span>
      </label>
      <p className="ob-note">Passwords and cookies are never imported.</p>
      {busy && (
        <p className="ob-status" role="status">
          Importing…
        </p>
      )}
      {s.phase === 'done' && s.result && (
        <p className={`ob-status${s.result.ok ? ' ok' : ' bad'}`} role="status">
          {s.result.ok && <IconCheck />}
          <span>{s.result.error ? s.result.error : importSummary(s.result)}</span>
        </p>
      )}
    </div>
  )
}

export function SpacesStep(props: {
  spaces: Space[]
  /** The Space holding this welcome page can't be removed from here. */
  lockedId?: string
  onRename: (id: string, name: string) => void
  onColor: (id: string, color: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const only = props.spaces.length <= 1
  return (
    <div className="ob-stack">
      <ul className="ob-spaces">
        {props.spaces.map((s) => (
          <li key={s.id} className="ob-space">
            <div className="ob-space-row">
              <button
                type="button"
                className="ob-dot"
                style={{ '--swatch': s.color } as CSSProperties}
                aria-label={`Colour for ${s.name}`}
                aria-expanded={open === s.id}
                onClick={() => setOpen(open === s.id ? null : s.id)}
              />
              <input
                key={`${s.id}:${s.name}`}
                className="ob-input ob-space-name"
                aria-label={`Name of ${s.name}`}
                defaultValue={s.name}
                maxLength={80}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  if (v && v !== s.name) props.onRename(s.id, v)
                  else e.target.value = s.name
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.stopPropagation() // editing a name never advances or skips the step
                    if (e.key === 'Escape') (e.target as HTMLInputElement).value = s.name
                    ;(e.target as HTMLInputElement).blur()
                  }
                }}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${s.name}`}
                title={s.id === props.lockedId ? 'This Space holds the welcome page. Finish first.' : only ? 'Keep at least one Space' : 'Remove'}
                disabled={only || s.id === props.lockedId}
                onClick={() => props.onRemove(s.id)}
              >
                <IconClose />
              </button>
            </div>
            {open === s.id && (
              <div className="ob-swatches" role="radiogroup" aria-label="Colour">
                {SPACE_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={c.toLowerCase() === s.color.toLowerCase()}
                    aria-label={c}
                    className="ob-swatch"
                    style={{ '--swatch': c } as CSSProperties}
                    onClick={() => props.onColor(s.id, c)}
                  />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-secondary ob-add" onClick={props.onAdd}>
        <IconPlus />
        Add a Space
      </button>
    </div>
  )
}

/** Pick one or more; each becomes its own Music panel. Order follows the tiles. */
export function MusicStep({ value, onChange }: { value: readonly string[]; onChange: (ids: MusicChoice[]) => void }) {
  const toggle = (id: MusicChoice) => {
    const on = value.includes(id)
    onChange(MUSIC_CHOICES.map((m) => m.id).filter((x) => (x === id ? !on : value.includes(x))))
  }
  return (
    <div className="ob-tiles" role="group" aria-label="Music services">
      {MUSIC_CHOICES.map((m) => {
        const on = value.includes(m.id)
        return (
          <button key={m.id} type="button" role="checkbox" aria-checked={on} className="ob-tile" onClick={() => toggle(m.id)}>
            {m.label}
            {on && <IconCheck />}
          </button>
        )
      })}
    </div>
  )
}

export function BrowserStep({ result, isDefault }: { result: DefaultBrowserResult | null; isDefault: boolean }) {
  return (
    <div className="ob-stack">
      <p className="ob-note">Links from other apps will open in Lumen&rsquo;s Inbox.</p>
      {(result || isDefault) && (
        <p className={`ob-status${result?.ok || isDefault ? ' ok' : ' bad'}`} role="status">
          {(result?.ok || isDefault) && <IconCheck />}
          <span>{result?.message ?? 'Lumen is already your default browser.'}</span>
        </p>
      )}
    </div>
  )
}
