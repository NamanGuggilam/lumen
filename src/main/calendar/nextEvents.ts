import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { parseCalendarOutput, type CalendarResult } from '../../shared/sidebarExtras'

const CACHE_MS = 2 * 60_000
/** The first call can sit behind macOS's permission prompt: give the person time to answer it. */
const TIMEOUT_MS = 60_000

/**
 * The next calendar events, read by the small `lumen-calendar` helper (EventKit: whatever the Mac's Calendar syncs,
 * Google included). Opt-in (settings.sidebar.calendar); never run under LUMEN_TEST. Cached briefly; one run at a time.
 */
export class NextEvents {
  private cache: { at: number; result: CalendarResult } | null = null
  private running: Promise<CalendarResult> | null = null

  constructor(
    private readonly helperPath: () => string,
    private readonly enabled: () => boolean,
    private readonly now: () => number = Date.now,
    private readonly run: (path: string) => Promise<string> = runHelper,
  ) {}

  async get(): Promise<CalendarResult> {
    if (!this.enabled()) return { state: 'off' }
    if (this.cache && this.now() - this.cache.at < CACHE_MS) return this.cache.result
    this.running ??= this.read().finally(() => (this.running = null))
    return this.running
  }

  private async read(): Promise<CalendarResult> {
    const path = this.helperPath()
    let result: CalendarResult
    if (process.platform !== 'darwin' || process.env.LUMEN_TEST || !existsSync(path)) result = { state: 'unavailable' }
    else {
      try {
        result = parseCalendarOutput(await this.run(path))
      } catch {
        result = { state: 'unavailable' }
      }
    }
    this.cache = { at: this.now(), result }
    return result
  }
}

function runHelper(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(path, [], { timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)))
  })
}
