import { join } from 'node:path'
import { ModifierTracker } from '../peek/triggers'
import { markCertEligible, proceedAnyway } from '../net/certGate'
import { RecoveryLimiter } from '../net/rateLimit'
import { wireLoadErrors } from './loadErrors'

/** Lumen's internal pages live under lumen://… and are rendered from our own bundle. */
export const INTERNAL_PARTITION = 'persist:lumen-internal'
export const SETTINGS_URL = 'lumen://settings'
export const DOWNLOADS_URL = 'lumen://downloads'
export const TRAIL_URL = 'lumen://trail'
/** Internal page name -> renderer entry (src/renderer/<name>.html). Unknown names fall back to settings. */
const INTERNAL_PAGES = new Set(['settings', 'downloads', 'trail'])
/** Canonical lumen:// URL for typed input ("lumen://downloads/" etc.), else settings. */
export function internalPageUrl(url: string): string {
  const page = url.trim().replace(/^lumen:\/\//i, '').split(/[/?#]/)[0]!.toLowerCase()
  return INTERNAL_PAGES.has(page) ? `lumen://${page}` : SETTINGS_URL
}
export function isInternalUrl(url: string): boolean {
  return /^lumen:\/\//i.test(url)
}
const RENDERER_URL = process.env['ELECTRON_RENDERER_URL']
function loadInternalPage(wc: Electron.WebContents, url: string): void {
  // lumen://welcome (onboarding) is loaded only when main opens it; typed URLs never route there.
  const page = url.replace(/^lumen:\/\//i, '').split(/[/?#]/)[0]!.toLowerCase()
  const name = page === 'welcome' ? 'onboarding' : internalPageUrl(url).replace('lumen://', '')
  const hash = /^[a-z]+$/i.test(url.split('#')[1] ?? '') ? url.split('#')[1]! : '' // lumen://settings#privacy
  if (RENDERER_URL) void wc.loadURL(`${RENDERER_URL}/${name}.html${hash ? `#${hash}` : ''}`).catch(() => {})
  else void wc.loadFile(join(__dirname, `../renderer/${name}.html`), hash ? { hash } : undefined).catch(() => {})
}
import { WebContentsView, type WebContents } from 'electron'
import type { ID, Tab, TabRuntime } from '../../shared/model'
import { isTranslatedUrl, shouldOfferTranslation } from '../../shared/translate'
import { systemLanguages } from '../compat/languages'

export type TabMeta = Partial<Pick<Tab, 'url' | 'title' | 'faviconUrl' | 'navHistory'>>

export interface LiveTabCallbacks {
  onRuntime: (id: ID, patch: Partial<TabRuntime>) => void
  onMeta: (id: ID, meta: TabMeta) => void
  /** A committed main-frame navigation (for history). */
  onVisit: (id: ID, url: string) => void
  onTitle: (id: ID, url: string, title: string) => void
  /** Zen is on and this address rests (shared/zen.ts). */
  zenBlocks?: (url: string) => boolean
  /** Zen turned a page back because you tried to go there (not a tab that was already open when Zen began). */
  onZenPull?: (url: string) => void
  onOpenWindow: (openerId: ID, url: string, disposition: string) => void
  /** Shift+click ("Open link in split"). Chromium reports it as disposition 'new-window'. Falls back to onOpenWindow when absent. */
  onOpenInSplit?: (openerId: ID, url: string) => void
  attachInput: (wc: WebContents) => void
  /** Offline-retry settings (read live). */
  network?: () => { autoRetryOffline: boolean; offlinePollSeconds: number }
  // --- Peek (clearly-marked addition) ---
  /**
   * Link-open intent Peek may want. Return true if handled (Peek opened): the default navigation/window is then suppressed.
   * `modifierDown`: a ⌘⇧ mouse-down was tracked just before a 'foreground-tab' window-open.
   */
  onPeekIntent?: (openerId: ID, intent: { kind: 'navigate' | 'window'; url: string; disposition?: string; modifierDown: boolean }) => boolean
}

const MAX_NAV_ENTRIES = 50
/** Isolated world for reading `<html lang>` (other Lumen reads use their own ids). */
const PAGE_LANG_WORLD = 1004
/** Zen pauses what a resting page plays (the read world: DOM only). */
const ZEN_WORLD = 1002

/** A tab that currently has a WebContentsView. Discarding destroys it; the model keeps the Tab. */
export class LiveTab {
  readonly view: WebContentsView
  runtime: TabRuntime = {
    live: true,
    loading: false,
    progress: 0,
    audible: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    crashed: false,
  }

  constructor(
    readonly id: ID,
    tab: Pick<Tab, 'url' | 'navHistory' | 'zoom'>,
    partition: string,
    private readonly cb: LiveTabCallbacks,
    /** Peek expand: take over an existing (already loaded) view instead of creating one. No reload. */
    adopt?: WebContentsView,
  ) {
    this.internal = adopt ? false : isInternalUrl(tab.url)
    this.view = adopt ?? new WebContentsView({
      webPreferences: this.internal
        ? {
            // Lumen's own pages (lumen://settings): the UI bridge, in an isolated partition.
            // Navigation is locked below so web content can never end up in this privileged view.
            partition: INTERNAL_PARTITION,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            preload: join(__dirname, '../preload/index.js'),
          }
        : {
            partition,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
            // Media Session reader only: isolated world, exposes nothing to the page (see src/preload/media.ts).
            preload: join(__dirname, '../preload/media.js'),
          },
    })
    this.view.setBackgroundColor(this.internal ? '#00000000' : '#ffffff')
    this.internalUrl = tab.url
    this.wire()
    cb.attachInput(this.wc)
    if (tab.zoom) this.wc.setZoomFactor(tab.zoom)

    if (adopt) {
      // Already loaded by Peek: sync runtime/meta from the live WebContents, do not navigate.
      const wc = this.wc
      this.set({ ...this.navFlags(), loading: wc.isLoading(), progress: wc.isLoading() ? 0.7 : 1 })
      this.cb.onMeta(id, { url: wc.getURL(), title: wc.getTitle(), navHistory: this.captureNav() })
      return
    }

    if (this.internal) {
      this.lockNavigation()
      loadInternalPage(this.wc, tab.url)
      return
    }

    const nav = tab.navHistory
    // Zen: a resting address is not loaded at all (the card stands in until Zen ends, then it loads).
    if (this.cb.zenBlocks?.(tab.url)) this.rest(tab.url)
    else if (nav && nav.entries.length > 0) {
      const index = Math.min(Math.max(0, nav.index), nav.entries.length - 1)
      void this.wc.navigationHistory.restore({ entries: nav.entries, index }).catch(() => {})
    } else {
      void this.wc.loadURL(tab.url).catch(() => {})
    }
  }

  private readonly mods = new ModifierTracker(process.platform === 'darwin')

  private internalUrl = ''
  private disposeErrors: (() => void) | null = null

  /** Lumen's own privileged page (lumen://…). */
  readonly internal: boolean

  private isInternalView(): boolean {
    return this.internal
  }

  get wc(): WebContents {
    return this.view.webContents
  }

  /** A privileged internal view may only ever show its own bundled page. */
  private lockNavigation(): void {
    const own = this.wc
    own.on('will-navigate', (e) => e.preventDefault())
    own.on('will-redirect', (e) => e.preventDefault())
    own.setWindowOpenHandler(() => ({ action: 'deny' }))
  }

  private set(patch: Partial<TabRuntime>): void {
    this.runtime = { ...this.runtime, ...patch }
    this.cb.onRuntime(this.id, patch)
  }

  private navFlags(): Partial<TabRuntime> {
    const h = this.wc.navigationHistory
    return { canGoBack: h.canGoBack(), canGoForward: h.canGoForward() }
  }

  private captureNav(): TabMeta['navHistory'] {
    const h = this.wc.navigationHistory
    const all = h.getAllEntries()
    let index = h.getActiveIndex()
    let entries = all.map((e) => ({ url: e.url, title: e.title }))
    if (entries.length > MAX_NAV_ENTRIES) {
      const start = Math.max(0, Math.min(index - MAX_NAV_ENTRIES + 1, entries.length - MAX_NAV_ENTRIES))
      entries = entries.slice(start, start + MAX_NAV_ENTRIES)
      index -= start
    }
    return { entries, index }
  }

  private wire(): void {
    const wc = this.wc
    const id = this.id
    if (this.isInternalView()) {
      // Internal page: runtime state + title only. Its URL stays lumen://… and it's never in history.
      wc.on('did-start-loading', () => this.set({ loading: true, progress: 0.1, crashed: false }))
      wc.on('did-stop-loading', () => this.set({ loading: false, progress: 1 }))
      wc.on('page-title-updated', (_e, title) => this.cb.onMeta(id, { title }))
      // Our own page: reload it instead of showing a crash card (rate-limited so a crash loop can't spin).
      const limiter = new RecoveryLimiter(3, 30_000)
      wc.on('render-process-gone', (_e, d) => {
        try {
          console.error('[crash] internal page renderer gone:', d.reason)
          if (d.reason === 'clean-exit') return
          if (!limiter.tryAcquire()) return this.set({ crashed: true, loading: false })
          setTimeout(() => {
            if (!wc.isDestroyed()) loadInternalPage(wc, this.internalUrl)
          }, 150)
        } catch (err) {
          console.error('[crash] internal recovery failed', err)
        }
      })
      return
    }
    markCertEligible(wc)
    this.disposeErrors = wireLoadErrors(wc, {
      set: (patch) => this.set(patch),
      current: () => this.runtime.loadError,
      network: () => this.cb.network?.() ?? { autoRetryOffline: true, offlinePollSeconds: 3 },
    }).dispose
    wc.on('did-start-loading', () => this.set({ loading: true, progress: 0.1, crashed: false }))
    wc.on('did-navigate', (_e, url) => {
      this.set({ ...this.navFlags(), progress: Math.max(this.runtime.progress, 0.3) })
      this.cb.onMeta(id, { url })
      this.cb.onVisit(id, url)
    })
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      this.set(this.navFlags())
      this.cb.onMeta(id, { url, navHistory: this.captureNav() })
    })
    wc.on('dom-ready', () => this.set({ progress: Math.max(this.runtime.progress, 0.7) }))
    wc.on('did-stop-loading', () => {
      this.set({ ...this.navFlags(), loading: false, progress: 1 })
      // A resting tab that never loaded has no address of its own: keep the one it was asked for.
      if (!(this.runtime.zenBlocked && !wc.getURL())) this.cb.onMeta(id, { url: wc.getURL(), navHistory: this.captureNav() })
      void this.readPageLanguage()
    })
    wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument && this.runtime.translateFrom) this.set({ translateFrom: null })
      // Zen: a resting site does not load (this also catches addresses typed or opened by Lumen itself).
      if (!d.isMainFrame || d.isSameDocument) return
      if (this.cb.zenBlocks?.(d.url)) {
        this.cb.onZenPull?.(d.url)
        // Stopped on the next turn: stopping a navigation from inside its own start event takes the app down.
        setImmediate(() => !wc.isDestroyed() && wc.stop())
        this.rest(d.url)
      } else if (this.runtime.zenBlocked && /^https?:/i.test(d.url)) this.wake()
    })
    // Main-frame failures become an error page in wireLoadErrors (ABORTED/-3 is ignored there).
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) this.set({ loading: false, progress: 1 })
    })
    wc.on('page-title-updated', (_e, title) => {
      this.cb.onMeta(id, { title })
      this.cb.onTitle(id, wc.getURL(), title)
    })
    wc.on('page-favicon-updated', (_e, favicons) => {
      if (favicons[0]) this.cb.onMeta(id, { faviconUrl: favicons[0] })
    })
    wc.on('audio-state-changed', (e) => this.set({ audible: e.audible }))
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') this.set({ crashed: true, loading: false })
    })
    // Peek: remember ⌘⇧ mouse-downs (no modifier info reaches setWindowOpenHandler).
    wc.on('before-mouse-event', (_e, m) => this.mods.onMouse(m))
    wc.on('will-navigate', (e) => {
      if (!e.isMainFrame || e.isSameDocument) return
      if (this.cb.zenBlocks?.(e.url)) {
        e.preventDefault()
        this.cb.onZenPull?.(e.url)
        return this.rest(e.url)
      }
      if (this.cb.onPeekIntent?.(id, { kind: 'navigate', url: e.url, modifierDown: false })) e.preventDefault()
    })
    // Zen: a redirect that leads to a resting site stops there (a search result's link, a short link).
    wc.on('will-redirect', (e) => {
      if (!e.isMainFrame || !this.cb.zenBlocks?.(e.url)) return
      e.preventDefault()
      this.cb.onZenPull?.(e.url)
      this.rest(e.url)
    })
    wc.setWindowOpenHandler(({ url, disposition }) => {
      const modifierDown = disposition === 'foreground-tab' ? this.mods.consume() : false
      if (this.cb.onPeekIntent?.(id, { kind: 'window', url, disposition, modifierDown })) return { action: 'deny' }
      if (disposition === 'new-window' && this.cb.onOpenInSplit) this.cb.onOpenInSplit(id, url)
      else this.cb.onOpenWindow(id, url, disposition)
      return { action: 'deny' }
    })
  }

  /**
   * The page's declared language (`<html lang>`), read in an isolated world (nothing runs in the page's own world).
   * Offered for translation only when none of your languages share it, and not on a page that is already translated.
   */
  private async readPageLanguage(): Promise<void> {
    const wc = this.wc
    if (this.internal || wc.isDestroyed()) return
    const url = wc.getURL()
    if (!/^https?:/i.test(url) || isTranslatedUrl(url)) return void (this.runtime.translateFrom && this.set({ translateFrom: null }))
    let lang = ''
    try {
      const r: unknown = await wc.executeJavaScriptInIsolatedWorld(PAGE_LANG_WORLD, [{ code: 'document.documentElement.lang || ""' }])
      lang = typeof r === 'string' ? r.slice(0, 35) : ''
    } catch {
      return
    }
    if (wc.isDestroyed() || wc.getURL() !== url) return
    const offer = shouldOfferTranslation(lang, systemLanguages()) ? lang : null
    if (offer !== (this.runtime.translateFrom ?? null)) this.set({ translateFrom: offer })
  }

  navigate(url: string): void {
    if (this.internal) return // internal pages never navigate (privileged view)
    if (this.cb.zenBlocks?.(url)) {
      this.cb.onZenPull?.(url)
      return this.rest(url) // Zen: never asked for
    }
    void this.wc.loadURL(url).catch(() => {})
  }
  back(): void {
    if (this.wc.navigationHistory.canGoBack()) this.wc.navigationHistory.goBack()
  }
  forward(): void {
    if (this.wc.navigationHistory.canGoForward()) this.wc.navigationHistory.goForward()
  }
  reload(hard = false, fallbackUrl?: string): void {
    if (this.runtime.crashed) {
      this.set({ crashed: false })
      void this.wc.loadURL(fallbackUrl ?? this.wc.getURL()).catch(() => {})
      return
    }
    const failed = this.runtime.loadError
    if (failed) {
      // Error page: "Try again" loads the failed URL afresh; the card stays until it succeeds.
      void this.wc.loadURL(failed.url).catch(() => {})
      return
    }
    if (hard) this.wc.reloadIgnoringCache()
    else this.wc.reload()
  }
  /** Certificate warning, "Proceed anyway": allow this host + certificate for the session, then retry. */
  certProceed(): void {
    const e = this.runtime.loadError
    if (!e || e.kind !== 'cert' || this.internal) return
    if (proceedAnyway(this.wc)) void this.wc.loadURL(e.url).catch(() => {})
  }
  /** Error page "Go back": previous page if there is one, else a blank page. */
  /** Zen: this address rests. The card covers the page; what the page under it plays is paused and muted. */
  rest(url: string): void {
    if (this.internal || this.runtime.zenBlocked === url) return
    this.wc.setAudioMuted(true)
    void this.wc.executeJavaScriptInIsolatedWorld(ZEN_WORLD, [{ code: `document.querySelectorAll('video, audio').forEach((m) => { try { m.pause() } catch {} })` }]).catch(() => {})
    this.set({ zenBlocked: url, loading: false })
  }
  /** Zen is off (or you went somewhere else): the card goes and the sound is as you left it. */
  wake(): void {
    if (!this.runtime.zenBlocked) return
    this.wc.setAudioMuted(this.runtime.muted)
    this.set({ zenBlocked: null })
  }
  errorBack(): void {
    if (this.internal) return
    if (this.runtime.zenBlocked) return this.wake() // back to the page that was under the card
    if (this.wc.navigationHistory.canGoBack()) this.wc.navigationHistory.goBack()
    else void this.wc.loadURL('about:blank').catch(() => {})
  }
  stop(): void {
    this.wc.stop()
  }
  setMuted(muted: boolean): void {
    this.wc.setAudioMuted(muted)
    this.set({ muted })
  }
  destroy(): void {
    this.disposeErrors?.()
    if (!this.wc.isDestroyed()) this.wc.close()
  }
}
