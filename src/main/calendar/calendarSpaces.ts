import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { calEventKey, dueOffer, parseCalendarOutput, upNext, type CalendarRead, type CalEvent, type CalSpace, type UpNext } from '../../shared/calendarSpaces'

/** The helper is re-run this often; what it returned is re-checked against the clock every tick. */
const READ_EVERY_MS = 2 * 60_000
export const CALENDAR_TICK_MS = 30_000
/** The first run can sit behind macOS's permission prompt: give the person time to answer it. */
const TIMEOUT_MS = 60_000
const UP_NEXT_HORIZON_MS = 12 * 3_600_000

export interface CalendarDeps {
  helperPath(): string
  /** settings.calendar */
  settings(): { spaces: boolean; showNext: boolean; leadMinutes: number }
  spaces(): CalSpace[]
  activeSpaceId(): string | null
  offer(event: CalEvent, space: CalSpace): void
  /** What the bar shows changed. */
  changed(): void
  now?: () => number
  run?: (path: string) => Promise<string>
}

/**
 * Calendar Spaces (shared/calendarSpaces.ts). Off unless settings.calendar.spaces is on (turning it on is what makes
 * macOS ask for calendar access). The helper never runs under LUMEN_TEST; tests hand events to `setEvents`.
 */
export class CalendarSpaces {
  private read: CalendarRead = { state: 'unavailable' }
  private readAt = 0
  private reading = false
  private readonly offered = new Set<string>()
  private next: UpNext | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly d: CalendarDeps) {}

  get upNext(): UpNext | null {
    const s = this.d.settings()
    return s.spaces && s.showNext ? this.next : null
  }
  get state(): CalendarRead['state'] | 'off' {
    return this.d.settings().spaces ? this.read.state : 'off'
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), CALENDAR_TICK_MS)
    this.timer.unref?.()
    void this.tick()
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Tests: these are the calendar's events. */
  setEvents(events: CalEvent[]): void {
    this.read = { state: 'ok', events }
    this.readAt = Number.MAX_SAFE_INTEGER
  }

  async tick(): Promise<void> {
    const now = (this.d.now ?? Date.now)()
    const s = this.d.settings()
    if (!s.spaces) {
      if (this.next) {
        this.next = null
        this.d.changed()
      }
      return
    }
    if (now - this.readAt >= READ_EVERY_MS && !this.reading) {
      this.reading = true
      try {
        this.read = await this.readHelper()
      } finally {
        this.reading = false
        this.readAt = now
      }
    }
    const events = this.read.state === 'ok' ? this.read.events : []
    const spaces = this.d.spaces()
    const due = dueOffer(events, spaces, now, this.d.activeSpaceId(), this.offered, s.leadMinutes * 60_000, 10 * 60_000)
    if (due) {
      this.offered.add(calEventKey(due.event))
      this.d.offer(due.event, due.space)
    }
    const next = upNext(events, spaces, now, UP_NEXT_HORIZON_MS)
    if (JSON.stringify(next) !== JSON.stringify(this.next)) {
      this.next = next
      this.d.changed()
    }
  }

  private async readHelper(): Promise<CalendarRead> {
    const path = this.d.helperPath()
    if (process.platform !== 'darwin' || process.env.LUMEN_TEST || !path || !existsSync(path)) return { state: 'unavailable' }
    try {
      return parseCalendarOutput(await (this.d.run ?? runHelper)(path))
    } catch {
      return { state: 'unavailable' }
    }
  }
}

function runHelper(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(path, [], { timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)))
  })
}
