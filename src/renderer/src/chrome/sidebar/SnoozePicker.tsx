import { useRef, useState } from 'react'
import { useDismiss, useHold } from './menu'
import { fromLocalInput, toLocalInput } from './snooze'

/** Presentational date & time picker: native datetime-local (min = now) + Snooze. */
export function SnoozePickerPanel({
  now,
  onPick,
  onCancel,
}: {
  now: number
  onPick: (until: number) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(() => toLocalInput(now + 3600e3))
  const until = fromLocalInput(value)
  const valid = until !== null && until > now
  return (
    <div className="sb-pop sb-snooze-pop" role="dialog" aria-label="Snooze until" data-edge-hold="snooze-picker">
      <label className="sb-snooze-label" htmlFor="sb-snooze-at">
        Snooze until
      </label>
      <input
        id="sb-snooze-at"
        className="input sb-snooze-input"
        type="datetime-local"
        autoFocus
        min={toLocalInput(now)}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onCancel()
          if (e.key === 'Enter' && valid) onPick(until)
        }}
      />
      <div className="sb-pop-row sb-snooze-actions">
        <button className="sb-link" onClick={onCancel}>
          Cancel
        </button>
        <button className="sb-pop-foot sb-snooze-go" disabled={!valid} onClick={() => valid && onPick(until)}>
          Snooze
        </button>
      </div>
    </div>
  )
}

/** Floating picker anchored near the context-menu position. */
export function SnoozePicker({
  x,
  y,
  onPick,
  onClose,
}: {
  x: number
  y: number
  onPick: (until: number) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [now] = useState(() => Date.now())
  useHold('snooze-picker', true)
  useDismiss(ref, onClose)
  return (
    <div ref={ref} className="sb-snooze-anchor" style={{ left: x, top: y }}>
      <SnoozePickerPanel now={now} onPick={onPick} onCancel={onClose} />
    </div>
  )
}
