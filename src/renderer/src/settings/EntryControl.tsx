import { useEffect, useState } from 'react'
import { SPACE_PALETTE } from '../../../shared/model'
import { DEFAULT_SHORTCUTS, type CommandId } from '../../../shared/commands'
import type { Settings } from '../../../shared/settings'
import { AppIconPicker, ColorSwatches, FolderRow, ListEditor, MultiToggle, Segmented, Select, Slider, TextField, Toggle } from './controls'
import { CSS_DEBOUNCE_MS } from './constants'
import { ContrastConfirm, useContrastGuard } from './contrastGuard'
import { useDraft } from './hooks'
import { buildPatch, getAt } from './patch'
import type { Entry } from './registry'
import { assignShortcutPatch, findConflict } from './shortcuts'
import { ExtensionPicker, ShortcutRecorder } from './controls'

const api = () => window.browserAPI

export function setSetting(path: string, value: unknown): void {
  void api().invoke('settings:set', { patch: buildPatch(path, value) })
}

export function resetSetting(path?: string): void {
  void api().invoke('settings:reset', path ? { path } : {})
}

/** Accent swatches: the Space palette reads as the app's own earthy set. */
export const ACCENT_COLORS: readonly string[] = SPACE_PALETTE

export function CssEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft, flush] = useDraft(value, onChange, CSS_DEBOUNCE_MS)
  return (
    <div className="st-css-wrap">
      <textarea
        className="input st-css"
        value={draft}
        spellCheck={false}
        placeholder={'/* e.g. */\n.sb-root { --sidebar-pad: 8px; }'}
        aria-label="Custom CSS"
        rows={8}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={flush}
      />
      <div className="st-css-foot">
        <span className="st-dim">Applies as you type.</span>
        <button type="button" className="btn btn-ghost st-small" disabled={!value && !draft} onClick={() => resetSetting('appearance.customCSS')}>
          Reset
        </button>
      </div>
    </div>
  )
}

/** Window/card colour: a choice that drops text below AA asks "Save anyway?" first. */
function GuardedColor({ path, value, label, settings }: { path: string; value: string; label: string; settings: Settings }) {
  const g = useContrastGuard()
  // Bumped on Cancel so the hex field drops the rejected text and shows the saved value again.
  const [field, setField] = useState(0)
  const [, , mode, key] = path.split('.') as [string, string, 'light' | 'dark', 'background' | 'surface']
  const choose = (v: string) => {
    const colors = { ...settings.appearance.colors, [mode]: { ...settings.appearance.colors[mode], [key]: v } }
    g.guard(colors, () => setSetting(path, v))
  }
  return (
    <div className="st-text-wrap">
      <ColorSwatches key={field} value={value} colors={[]} label={label} defaultLabel="Default" onChange={choose} />
      {g.pending && (
        <ContrastConfirm
          issues={g.pending.issues}
          onConfirm={g.confirm}
          onCancel={() => {
            g.cancel()
            setField((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

export function EntryControl({ entry, settings, platform }: { entry: Entry; settings: Settings; platform: string }) {
  const path = entry.id
  const value = getAt(settings, path)
  const c = entry.control
  const label = entry.label

  switch (c.kind) {
    case 'toggle': {
      const on = Boolean(value) !== Boolean(c.invert)
      return <Toggle checked={on} label={label} onChange={(v) => setSetting(path, c.invert ? !v : v)} />
    }
    case 'segmented':
      return <Segmented value={String(value)} options={c.options} label={label} onChange={(v) => setSetting(path, v)} />
    case 'select':
      return <Select value={String(value)} options={c.options} label={label} onChange={(v) => setSetting(path, v)} />
    case 'slider':
      return (
        <Slider
          value={value === null ? null : Number(value)}
          min={c.min}
          max={c.max}
          step={c.step}
          format={c.format}
          ends={c.ends}
          neverLabel={c.neverLabel}
          fallback={c.fallback}
          label={label}
          onChange={(v) => setSetting(path, v)}
        />
      )
    case 'text': {
      const bad = path === 'search.customTemplate' && !String(value).includes('%s')
      return (
        <div className="st-text-wrap">
          <TextField value={String(value ?? '')} label={label} placeholder={c.placeholder} mono={c.mono} maxLength={c.maxLength} invalid={bad} onChange={(v) => setSetting(path, v)} />
          {bad && <span className="st-note st-note-error">Add %s where the search words go.</span>}
        </div>
      )
    }
    case 'accent':
      return <ColorSwatches value={String(value ?? '')} colors={ACCENT_COLORS} label={label} defaultLabel="Default" onChange={(v) => setSetting(path, v)} />
    case 'color':
      return <GuardedColor path={path} value={String(value ?? '')} label={label} settings={settings} />
    case 'folder':
      return (
        <FolderRow
          value={String(value ?? '')}
          emptyLabel="System Downloads folder"
          onChoose={() =>
            void api()
              .invoke('downloads:chooseDirectory')
              .then((dir) => dir && setSetting(path, dir))
          }
          onClear={() => setSetting(path, '')}
        />
      )
    case 'appIcon':
      return <AppIconPicker value={String(value)} options={c.options} label={label} onChange={(v) => setSetting(path, v)} />
    case 'multi':
      return <MultiToggle values={(value as string[]) ?? []} options={c.options} label={label} onChange={(v) => setSetting(path, v)} />
    case 'list':
      return <ListEditor items={(value as string[]) ?? []} placeholder={c.placeholder} maxItems={c.maxItems} label={label} onChange={(v) => setSetting(path, v)} />
    case 'extension':
      return <ExtensionPicker value={String(value ?? '')} label={label} onChange={(v) => setSetting(path, v)} />
    case 'css':
      return <CssEditor value={String(value ?? '')} onChange={(v) => setSetting(path, v)} />
    case 'onboarding':
      return value ? (
        <button type="button" className="btn btn-secondary st-small" onClick={() => setSetting(path, false)}>
          Show again
        </button>
      ) : (
        <span className="st-dim">Will show at next launch</span>
      )
    case 'shortcut': {
      const id = c.command as CommandId
      return (
        <ShortcutRecorder
          accelerator={String(value ?? '')}
          platform={platform}
          label={label}
          findConflict={(a) => findConflict(settings.shortcuts, id, a, platform)}
          onAssign={(a, conflict) => void api().invoke('settings:set', { patch: assignShortcutPatch(id, a, conflict) })}
        />
      )
    }
    case 'section':
      return null
  }
}

/** Shortcuts that differ from their defaults. */
export function changedShortcuts(settings: Settings): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, def] of Object.entries(DEFAULT_SHORTCUTS)) if (settings.shortcuts[id as CommandId] !== def) out[id] = def
  return out
}

/** Re-run an async loader when deps change, with a cancel guard. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]): T | null {
  const [v, setV] = useState<T | null>(null)
  useEffect(() => {
    let live = true
    load()
      .then((r) => live && setV(r))
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return v
}
