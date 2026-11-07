import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Session } from 'electron'
import { ElectronBlocker, Request, adsAndTrackingLists, type Fetch } from '@ghostery/adblocker-electron'
import { PageBlockCounter } from './siteInfo'
import { hostMatchesException, hostOfUrl, normalizeExceptions } from './hosts'
import { getRequestHooks } from './requestHooks'
import { mergeBeforeRequest } from '../../shared/webRequestMerge'

export interface BlockerStatus {
  enabled: boolean
  ready: boolean
  error?: string
  blockedTotal: number
}

export interface ContentBlockerOptions {
  /** Directory for the serialized engine (e.g. join(app.getPath('userData'), 'adblock')). */
  cacheDir: string
  /** Defaults to the global fetch (works in Electron main). */
  fetch?: Fetch
  /** Filter list URLs. Defaults to Ghostery's prebuilt ads + tracking lists. */
  lists?: string[]
  /** Refresh at most this often. Default 24h. */
  refreshMs?: number
  now?: () => number
}

const DAY_MS = 24 * 60 * 60_000
const CACHE_FILE = 'engine.bin'

/** Subset of Electron's OnBeforeRequestListenerDetails we use (keeps the logic unit-testable). */
export interface RequestDetails {
  id: number
  url: string
  resourceType: string
  referrer: string
  webContentsId?: number
  webContents?: { getURL(): string; isDestroyed?(): boolean } | null
  frame?: { url: string; top?: { url: string } | null } | null
}

type Verdict = { cancel: true } | { redirectURL: string } | Record<string, never>

/**
 * Ad & tracker blocking on top of @ghostery/adblocker.
 *
 * webRequest events used: ONLY `onBeforeRequest` (one listener per session, owned by us).
 * NOT used: `onBeforeSendHeaders` (Lumen's Google sign-in UA fix owns it) and `onHeadersReceived`
 * (the library uses it for CSP filters; we load none). We deliberately do not call the library's
 * `enableBlockingInSession`: it also registers a frame preload script + global ipcMain handlers for
 * cosmetic filtering, which would break the "pages see no extra globals" rule. Network blocking only.
 */
export class ContentBlocker {
  private engine: ElectronBlocker | null = null
  private enabled = true
  private exceptions = new Set<string>()
  private blockedTotal = 0
  private readonly pages = new PageBlockCounter()
  private error: string | undefined
  private timer: NodeJS.Timeout | null = null
  private loading: Promise<void> | null = null
  private attached = new WeakSet<Session>()
  private readonly now: () => number
  private readonly refreshMs: number

  constructor(private readonly opts: ContentBlockerOptions) {
    this.now = opts.now ?? Date.now
    this.refreshMs = opts.refreshMs ?? DAY_MS
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  /** Fire-and-forget: loads the cached engine, refreshes if stale, schedules the daily refresh. Never throws. */
  start(): void {
    void this.load()
    if (!this.timer) {
      this.timer = setInterval(() => void this.load(), Math.min(this.refreshMs, 60 * 60_000))
      this.timer.unref?.()
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Test seam: install an engine directly (no disk, no network). */
  /** Test/verification seam: replace the engine with an inline filter list (no network). */
  loadFilters(text: string): void {
    this.useEngine(ElectronBlocker.parse(text, { loadCosmeticFilters: false, loadNetworkFilters: true }))
  }

  useEngine(engine: ElectronBlocker): void {
    this.engine = engine
    this.error = undefined
  }

  /** Load the disk cache if needed, then download fresh lists when the cache is missing or stale. Never rejects. */
  async load(): Promise<void> {
    this.loading ??= this.loadInner()
      .catch(() => {})
      .finally(() => (this.loading = null))
    return this.loading
  }

  private async loadInner(): Promise<void> {
    const file = join(this.opts.cacheDir, CACHE_FILE)
    let age = Infinity
    try {
      const st = await stat(file)
      if (!this.engine) {
        try {
          this.engine = ElectronBlocker.deserialize(new Uint8Array(await readFile(file)))
        } catch {
          await unlink(file).catch(() => {}) // corrupt or from another library version
          this.engine = null
        }
      }
      if (this.engine) age = this.now() - st.mtimeMs
    } catch {
      /* no cache yet */
    }
    if (age >= this.refreshMs) await this.download(file)
  }

  private async download(file: string): Promise<void> {
    try {
      const f: Fetch = this.opts.fetch ?? ((u) => fetch(u))
      // Network filters only: no cosmetic/CSP/HTML filtering (see class comment).
      const engine = await ElectronBlocker.fromLists(f, this.opts.lists ?? adsAndTrackingLists, {
        loadCosmeticFilters: false,
        loadCSPFilters: false,
        enableHtmlFiltering: false,
        enableMutationObserver: false,
      })
      this.engine = engine
      this.error = undefined
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      await writeFile(tmp, engine.serialize())
      await rename(tmp, file)
    } catch (e) {
      // Keep serving the cached engine if we have one; the error only shows in status().
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  // ── live controls ─────────────────────────────────────────────────────────

  setEnabled(on: boolean): void {
    this.enabled = on
  }

  setExceptions(hosts: string[]): void {
    this.exceptions = new Set(normalizeExceptions(hosts))
  }

  /** Requests blocked on the page currently loaded in a webContents (resets on each new main-frame load). */
  blockedOnPage(webContentsId: number): number {
    return this.pages.get(webContentsId)
  }

  private count(d: RequestDetails): void {
    this.blockedTotal++
    if (d.webContentsId !== undefined) this.pages.increment(d.webContentsId)
  }

  status(): BlockerStatus {
    const s: BlockerStatus = { enabled: this.enabled, ready: this.engine !== null, blockedTotal: this.blockedTotal }
    if (this.error) s.error = this.engine ? `Using cached lists; last refresh failed: ${this.error}` : this.error
    return s
  }

  /** Install the (single) onBeforeRequest listener on a session. Idempotent per session. */
  attach(session: Session): void {
    if (this.attached.has(session)) return
    this.attached.add(session)
    session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      const own = details as unknown as RequestDetails
      // Extensions act first (Phase 7b); the blocker then judges either the original URL or the redirect target.
      const ext = getRequestHooks(session)?.beforeRequest(details)
      if (!ext) return callback(this.decide(own))
      void ext.then(
        (r) => callback(mergeBeforeRequest(r, details.url, (u) => this.decide(u === details.url ? own : { ...own, url: u }))),
        () => callback(this.decide(own)),
      )
    })
  }

  // ── decision ──────────────────────────────────────────────────────────────

  /** Page URLs for a request, best first: top-level webContents URL, top frame, own frame, referrer. */
  private pageUrls(d: RequestDetails): string[] {
    const urls: string[] = []
    try {
      if (d.webContents && !d.webContents.isDestroyed?.()) urls.push(d.webContents.getURL())
    } catch {
      /* destroyed mid-request */
    }
    try {
      if (d.frame) urls.push(d.frame.top?.url ?? '', d.frame.url)
    } catch {
      /* frame gone */
    }
    urls.push(d.referrer)
    return urls.filter(Boolean)
  }

  /** Decides block / redirect / pass for one request. Exposed for tests. */
  decide(d: RequestDetails): Verdict {
    const engine = this.engine
    if (d.resourceType === 'mainFrame') {
      if (d.webContentsId !== undefined) this.pages.reset(d.webContentsId) // a new page starts at zero
      return {}
    }
    if (!this.enabled || !engine) return {}
    const pages = this.pageUrls(d)
    if (this.exceptions.size > 0) {
      for (const u of pages) if (hostMatchesException(hostOfUrl(u), this.exceptions)) return {}
    }
    try {
      // Use the real top-level page as source: the referrer can be stripped by Referrer-Policy,
      // which would make every request look first-party.
      const request = Request.fromRawDetails({
        requestId: String(d.id),
        tabId: d.webContentsId ?? 0,
        url: d.url,
        sourceUrl: pages[0] ?? '',
        type: (d.resourceType || 'other') as never,
      })
      if (engine.config.guessRequestTypeFromUrl && request.type === 'other') request.guessTypeOfRequest()
      const { redirect, match } = engine.match(request)
      if (redirect) {
        this.count(d)
        return { redirectURL: redirect.dataUrl }
      }
      if (match) {
        this.count(d)
        return { cancel: true }
      }
    } catch {
      /* never break page loads because of a blocker bug */
    }
    return {}
  }
}
