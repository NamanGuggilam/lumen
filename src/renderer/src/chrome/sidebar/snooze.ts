import { availablePresets, snoozeUntil, SNOOZE_LABELS, type SnoozePreset } from '../../../../shared/snooze'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "9:00 AM" (locale-independent so labels and tests are stable). */
export function clock(d: Date): string {
  const h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** Whole calendar days from `now` to `then` (local). */
export function dayDiff(then: number, now: number): number {
  return Math.round((startOfDay(new Date(then)) - startOfDay(new Date(now))) / 86_400_000)
}

/** Day part: "today" / "tomorrow" / "Saturday" (within a week) / "Nov 14". */
function dayWord(then: Date, now: Date): string {
  const diff = dayDiff(then.getTime(), now.getTime())
  if (diff <= 0) return 'today'
  if (diff === 1) return 'tomorrow'
  if (diff < 7) return WEEKDAYS[then.getDay()]!
  return `${MONTHS[then.getMonth()]} ${then.getDate()}`
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Menu secondary text: "Tomorrow · 9:00 AM". */
export function whenLabel(until: number, now: number): string {
  const t = new Date(until)
  return `${cap(dayWord(t, new Date(now)))} · ${clock(t)}`
}

/** Archive popover text: "Back tomorrow at 9:00 AM". */
export function wakeLabel(until: number, now: number): string {
  const t = new Date(until)
  return `Back ${dayWord(t, new Date(now))} at ${clock(t)}`
}

export interface SnoozeChoice {
  preset: SnoozePreset
  label: string
  until: number
  when: string
}

/** Presets offered right now with their resolved times. */
export function snoozeChoices(now: Date = new Date()): SnoozeChoice[] {
  return availablePresets(now).map((preset) => {
    const until = snoozeUntil(preset, now)
    return { preset, label: SNOOZE_LABELS[preset], until, when: whenLabel(until, now.getTime()) }
  })
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Value for `<input type="datetime-local">` (local, minute precision). */
export function toLocalInput(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Parse a datetime-local value; null when empty or invalid. */
export function fromLocalInput(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v)
  if (!m) return null
  const t = new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!).getTime()
  return Number.isFinite(t) ? t : null
}
