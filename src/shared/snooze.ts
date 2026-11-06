/**
 * Snooze presets (pure; local time). "Later today" = +3h (or 6pm if that's sooner and still ahead),
 * "This evening" = 6pm today (only offered before 5pm), "Tomorrow" = 9am tomorrow,
 * "This weekend" = Saturday 9am, "Next week" = next Monday 9am.
 */
export type SnoozePreset = 'laterToday' | 'thisEvening' | 'tomorrow' | 'thisWeekend' | 'nextWeek'

export const SNOOZE_LABELS: Record<SnoozePreset, string> = {
  laterToday: 'Later today',
  thisEvening: 'This evening',
  tomorrow: 'Tomorrow',
  thisWeekend: 'This weekend',
  nextWeek: 'Next week',
}

const at = (base: Date, days: number, hour: number): number => {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  d.setHours(hour, 0, 0, 0)
  return d.getTime()
}

export function snoozeUntil(preset: SnoozePreset, now: Date = new Date()): number {
  const t = now.getTime()
  switch (preset) {
    case 'laterToday':
      return t + 3 * 3600e3
    case 'thisEvening':
      return at(now, 0, 18)
    case 'tomorrow':
      return at(now, 1, 9)
    case 'thisWeekend': {
      const dow = now.getDay() // 0 Sun … 6 Sat
      const days = dow === 6 ? 7 : (6 - dow + 7) % 7 || 7
      return at(now, days, 9)
    }
    case 'nextWeek': {
      const dow = now.getDay()
      const days = ((8 - dow) % 7) || 7 // next Monday (never today)
      return at(now, days, 9)
    }
  }
}

/** Presets that make sense right now ("This evening" only before 5pm; "This weekend" not on weekends). */
export function availablePresets(now: Date = new Date()): SnoozePreset[] {
  const out: SnoozePreset[] = ['laterToday']
  if (now.getHours() < 17) out.push('thisEvening')
  out.push('tomorrow')
  if (now.getDay() >= 1 && now.getDay() <= 4) out.push('thisWeekend')
  out.push('nextWeek')
  return out
}
