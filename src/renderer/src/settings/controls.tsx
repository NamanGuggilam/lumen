/**
 * Small reusable controls for the Settings page. Presentational: value in,
 * onChange out. Styled by controls.css (tokens only).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { IconCheck, IconClose, IconFolder, IconPlus } from '../icons'
import { FEEDBACK_MS } from './constants'
import { useDraft } from './hooks'
import { eventToAccelerator, formatAccelerator, type RecordResult } from './shortcuts'
import type { CommandId } from '../../../shared/commands'
import { COMMANDS } from '../../../shared/commands'
import glowIcon from '../../../../resources/app-icons/glow.png'
import cardIcon from '../../../../resources/app-icons/card.png'
import serifIcon from '../../../../resources/app-icons/serif.png'

export interface Opt {
  value: string
  label: string
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="st-toggle"
      onClick={() => onChange(!checked)}
    >
      <span className="st-toggle-knob" />
    </button>
  )
}

export function Segmented({ value, options, onChange, label }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string }) {
  const onKey = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    const next = options[(i + step + options.length) % options.length]
    if (next) onChange(next.value)
  }
  return (
    <div className="st-seg" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="st-seg-item"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Dock icon choice: small previews (the same PNGs main hands to app.dock.setIcon). */

export const APP_ICON_PREVIEWS: Record<string, string> = { serif: serifIcon, glow: glowIcon, card: cardIcon }

export function AppIconPicker({ value, options, onChange, label }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string }) {
  const onKey = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = options[(i + step + options.length) % options.length]
    if (next) onChange(next.value)
  }
  return (
    <div className="st-appicons" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="st-appicon"
          data-icon={o.value}
          onClick={() => onChange(o.value)}
        >
          <img src={APP_ICON_PREVIEWS[o.value]} alt="" draggable={false} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Several independent choices in the segmented look (each a checkbox; order follows the options). */
export function MultiToggle({ values, options, onChange, label }: { values: readonly string[]; options: Opt[]; onChange: (v: string[]) => void; label: string }) {
  const toggle = (v: string) => {
    const on = values.includes(v)
    // Keep the options' order so panels come out in a predictable order.
    onChange(options.map((o) => o.value).filter((x) => (x === v ? !on : values.includes(x))))
  }
  return (
    <div className="st-seg st-multi" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="checkbox" aria-checked={values.includes(o.value)} className="st-seg-item" onClick={() => toggle(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Select({ value, options, onChange, label }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string }) {
  return (
    <select className="input st-select" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export interface SliderProps {
  value: number | null
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number | null) => void
  label: string
  ends?: [string, string]
  /** Nullable settings: label for the null state ("Never"). */
  neverLabel?: string
  fallback?: number
}

export function Slider({ value, min, max, step, format, onChange, label, ends, neverLabel, fallback }: SliderProps) {
  const [draft, setDraft, flush] = useDraft<number | null>(value, onChange)
  const isNever = draft === null
  const shown = Math.min(max, Math.max(min, draft ?? fallback ?? min))
  const pct = ((shown - min) / (max - min || 1)) * 100
  return (
    <div className="st-slider-wrap">
      <div className="st-slider">
        <input
          type="range"
          className="st-range"
          min={min}
          max={max}
          step={step}
          value={shown}
          disabled={isNever}
          aria-label={label}
          aria-valuetext={isNever ? neverLabel : format(shown)}
          style={{ ['--pct' as string]: `${pct}%` }}
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={flush}
          onBlur={flush}
        />
        <span className="st-value tnum">{isNever ? neverLabel : format(shown)}</span>
      </div>
      {(ends || neverLabel) && (
        <div className="st-slider-foot">
          {ends ? (
            <>
              <span>{ends[0]}</span>
              <span>{ends[1]}</span>
            </>
          ) : (
            <span />
          )}
          {neverLabel && (
            <label className="st-check">
              <input
                type="checkbox"
                checked={isNever}
                onChange={(e) => {
                  setDraft(e.target.checked ? null : (fallback ?? min))
                  flush()
                }}
              />
              {neverLabel}
            </label>
          )}
        </div>
      )}
    </div>
  )
}

const HEX = /^#[0-9a-fA-F]{6}$/

export function ColorSwatches({
  value,
  colors,
  onChange,
  label,
  defaultLabel,
}: {
  value: string
  colors: readonly string[]
  onChange: (v: string) => void
  label: string
  /** When set, a leading "Default" swatch maps to ''. */
  defaultLabel?: string
}) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commitText = (t: string) => {
    setText(t)
    const v = t.startsWith('#') ? t : `#${t}`
    if (HEX.test(v)) onChange(v.toLowerCase())
  }
  return (
    <div className="st-swatches" role="radiogroup" aria-label={label}>
      <div className="st-swatch-row">
        {defaultLabel !== undefined && (
          <button type="button" role="radio" aria-checked={value === ''} aria-label={defaultLabel} title={defaultLabel} className="st-swatch st-swatch-default" onClick={() => onChange('')}>
            {value === '' && <IconCheck />}
          </button>
        )}
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value.toLowerCase() === c}
            aria-label={c}
            title={c}
            className="st-swatch"
            style={{ background: c }}
            onClick={() => onChange(c)}
          >
            {value.toLowerCase() === c && <IconCheck />}
          </button>
        ))}
        <input
          className="input st-hex tnum"
          value={text}
          placeholder="#rrggbb"
          aria-label={`${label} hex value`}
          spellCheck={false}
          maxLength={7}
          onChange={(e) => commitText(e.target.value)}
          onBlur={() => setText(value)}
        />
      </div>
    </div>
  )
}

export function TextField({
  value,
  onChange,
  placeholder,
  mono,
  maxLength,
  label,
  invalid,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  mono?: boolean
  maxLength?: number
  label: string
  invalid?: boolean
}) {
  const [draft, setDraft, flush] = useDraft(value, onChange)
  return (
    <input
      className={`input st-text${mono ? ' st-mono' : ''}`}
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      aria-label={label}
      aria-invalid={invalid || undefined}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => e.key === 'Enter' && flush()}
    />
  )
}

export function FolderRow({ value, onChoose, onClear, emptyLabel }: { value: string; onChoose: () => void; onClear: () => void; emptyLabel: string }) {
  return (
    <div className="st-folder">
      <span className={`st-folder-path${value ? '' : ' st-dim'}`} title={value || undefined}>
        {value || emptyLabel}
      </span>
      <button type="button" className="btn btn-secondary st-small" onClick={onChoose}>
        <IconFolder />
        Choose…
      </button>
      {value && (
        <button type="button" className="btn btn-ghost st-small" onClick={onClear}>
          Use default
        </button>
      )}
    </div>
  )
}

/** Keycap glyphs for an accelerator. */
export function Keys({ accelerator, platform }: { accelerator: string; platform: string }) {
  const parts = formatAccelerator(accelerator, platform)
  if (!parts.length) return <span className="st-dim">Not set</span>
  return (
    <span className="st-keys">
      {parts.map((p, i) => (
        <kbd key={i} className="st-key">
          {p}
        </kbd>
      ))}
    </span>
  )
}

export function ShortcutRecorder({
  accelerator,
  platform,
  findConflict,
  onAssign,
  label,
}: {
  accelerator: string
  platform: string
  findConflict: (accel: string) => CommandId | null
  onAssign: (accel: string, conflict: CommandId | null) => void
  label: string
}) {
  const [recording, setRecording] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState<{ accel: string; conflict: CommandId } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)

  const stop = () => {
    setRecording(false)
    btn.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    e.stopPropagation()
    const r: RecordResult = eventToAccelerator(e.nativeEvent, platform)
    if (r.kind === 'pending') return
    if (r.kind === 'cancel') {
      setMessage(null)
      return stop()
    }
    if (r.kind === 'error') return setMessage(r.message)
    const conflict = findConflict(r.accelerator)
    if (conflict) {
      setPending({ accel: r.accelerator, conflict })
      setMessage(null)
      return stop()
    }
    setMessage(null)
    setPending(null)
    onAssign(r.accelerator, null)
    stop()
  }

  return (
    <div className="st-shortcut">
      <button
        ref={btn}
        type="button"
        className={`st-recorder${recording ? ' recording' : ''}`}
        aria-label={`${label}: ${accelerator ? 'change shortcut' : 'set shortcut'}`}
        onClick={() => {
          setPending(null)
          setMessage(null)
          setRecording(true)
        }}
        onKeyDown={recording ? onKeyDown : undefined}
        onBlur={() => setRecording(false)}
      >
        {recording ? <span className="st-dim">Press keys… (Esc to cancel)</span> : <Keys accelerator={accelerator} platform={platform} />}
      </button>
      {message && (
        <span className="st-note st-note-error" role="alert">
          {message}
        </span>
      )}
      {pending && (
        <span className="st-note st-note-error" role="alert">
          Already used by {COMMANDS[pending.conflict].label}.
          <button
            type="button"
            className="link"
            onClick={() => {
              onAssign(pending.accel, pending.conflict)
              setPending(null)
            }}
          >
            Use anyway (unbind the other)
          </button>
          <button type="button" className="link st-link-quiet" onClick={() => setPending(null)}>
            Cancel
          </button>
        </span>
      )}
    </div>
  )
}

export function ListEditor({ items, onChange, placeholder, label, maxItems }: { items: string[]; onChange: (v: string[]) => void; placeholder: string; label: string; maxItems?: number }) {
  const [text, setText] = useState('')
  const add = () => {
    const v = text.trim().toLowerCase()
    if (!v || items.includes(v) || (maxItems && items.length >= maxItems)) return
    onChange([...items, v])
    setText('')
  }
  return (
    <div className="st-list">
      {items.length === 0 && <div className="st-dim st-list-empty">None yet.</div>}
      {items.map((it) => (
        <div key={it} className="st-list-row">
          <span className="st-list-text">{it}</span>
          <button type="button" className="icon-btn" aria-label={`Remove ${it}`} onClick={() => onChange(items.filter((x) => x !== it))}>
            <IconClose />
          </button>
        </div>
      ))}
      <form
        className="st-list-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input className="input st-text st-mono" value={text} placeholder={placeholder} aria-label={label} spellCheck={false} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-secondary st-small" disabled={!text.trim()}>
          <IconPlus />
          Add
        </button>
      </form>
    </div>
  )
}

/** Brief "Copied" style feedback flag. */
export function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false)
  const t = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(t.current), [])
  return [
    on,
    () => {
      setOn(true)
      window.clearTimeout(t.current)
      t.current = window.setTimeout(() => setOn(false), FEEDBACK_MS)
    },
  ]
}

/** Password manager picker: the installed extensions of the active profile, plus None. */
export function ExtensionPicker({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null)
  useEffect(() => {
    let live = true
    void window.browserAPI
      .invoke('extensions:list', {})
      .then((l) => live && setList(l.map((e) => ({ id: e.id, name: e.name }))))
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [])
  const options = [{ value: '', label: 'None' }, ...(list ?? []).map((e) => ({ value: e.id, label: e.name }))]
  // A saved choice that is no longer installed stays visible instead of silently becoming "None".
  if (value && list && !list.some((e) => e.id === value)) options.push({ value, label: `Not installed (${value.slice(0, 8)}…)` })
  return <Select value={value} options={options} label={label} onChange={onChange} />
}
