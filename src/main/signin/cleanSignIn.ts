/**
 * Clean Google sign-in. Google refuses sign-in from browsers it considers embedded/automated. Instead of signing in
 * inside a tab (profile session: extension preloads, request hooks, the CDP identity override), the flow runs in a
 * bare, in-memory session that Lumen never configures: no preloads, no injected scripts, no extensions, no
 * webRequest hooks, no debugger. Its identity is set on the session before the first request. The view sits exactly
 * over the tab's page card, so it looks like the tab. When Google hands off to the destination, every cookie from
 * the sign-in session is copied into the tab's profile session, the sign-in session is wiped, and the tab loads the
 * destination (now signed in).
 */
import { randomUUID } from 'node:crypto'
import { session as electronSession, WebContentsView, type Session, type View } from 'electron'
import type { Rect } from '../../shared/ipc'
import { cookieSetDetails, isGoogleSignInEntry, isSignInFinished } from '../../shared/googleSignIn'

export type SignInIdentity = 'firefox' | 'chrome'

export interface CleanSignInDeps {
  parent: View
  /**
   * Absolute path of out/preload/media.js. Firefox mode only: a bare Chromium session still has
   * window.chrome and Chromium userAgentData, which contradict a Firefox UA; the media preload's
   * lumen:identity exception (accounts.google.com only) removes them. Chrome mode runs with none.
   */
  preloadPath: string
  /** Child index to insert at: just below Lumen's overlay layer (never above the sidebar/palette). */
  insertIndex(): number
  /** Where the tab's page card is (window coordinates). */
  rect(): Rect
  radius(): number
  /** UA string for the identity (firefox: Firefox UA; chrome: reduced Chrome UA). */
  userAgent(identity: SignInIdentity): string
  identity(): SignInIdentity
  /** The tab's own (profile) session that receives the cookies. */
  targetSession(tabId: string): Session | null
  /** Sign-in finished: load `url` in the tab. */
  onDone(tabId: string, url: string): void
  /** A link inside the sign-in pages that opens a new window (Help, Privacy…): open it as a normal tab. */
  onOpenTab(url: string): void
  log?: (msg: string) => void
}

export class CleanSignIn {
  private view: WebContentsView | null = null
  private ses: Session | null = null
  private tabId: string | null = null
  private finishing = false
  private identity: 'firefox' | 'chrome' | null = null

  constructor(private readonly d: CleanSignInDeps) {}

  get activeTabId(): string | null {
    return this.tabId
  }

  isEntry(url: string): boolean {
    return isGoogleSignInEntry(url)
  }

  /** Start (or redirect) the sign-in for `tabId` at `url`. */
  open(tabId: string, url: string): void {
    // Same tab, same identity: just follow the new sign-in URL. A changed identity gets a fresh session.
    if (this.view && this.tabId === tabId && this.identity === this.d.identity()) {
      void this.view.webContents.loadURL(url).catch(() => {})
      return
    }
    this.close()
    this.tabId = tabId
    this.identity = this.d.identity()
    this.finishing = false
    // Unique, in-memory partition: never configured by Lumen (getSession), so no hooks/preloads/extensions apply.
    const ses = electronSession.fromPartition(`lumen-signin-${randomUUID()}`)
    ses.setUserAgent(this.d.userAgent(this.identity))
    ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    ses.setPermissionCheckHandler(() => false)
    this.ses = ses
    // Firefox mode: identity-shape preload only (see preloadPath). Chrome mode: no preload at all.
    const preload = this.identity === 'firefox' ? this.d.preloadPath : undefined
    const view = new WebContentsView({ webPreferences: { session: ses, preload, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    view.setBackgroundColor('#ffffff')
    view.setBorderRadius(this.d.radius())
    this.view = view
    const wc = view.webContents
    wc.setWindowOpenHandler(({ url: u }) => {
      if (/^https?:/i.test(u)) this.d.onOpenTab(u)
      return { action: 'deny' }
    })
    const check = (e: { preventDefault(): void }, next: string) => {
      if (this.finishing || !isSignInFinished(next)) return
      e.preventDefault() // never load the destination itself in the bare session
      void this.finish(next)
    }
    wc.on('will-redirect', (e) => check(e, e.url))
    wc.on('will-navigate', (e) => check(e, e.url))
    wc.on('did-navigate', (_e, u) => {
      if (!this.finishing && isSignInFinished(u)) void this.finish(u)
    })
    this.d.parent.addChildView(view, this.d.insertIndex())
    this.layout()
    void wc.loadURL(url).catch(() => {})
  }

  /** Keep the sign-in view over the page card (window resize, sidebar dock…). */
  layout(): void {
    if (!this.view) return
    this.view.setBounds(this.d.rect())
    this.view.setBorderRadius(this.d.radius())
  }

  /** Bring it back above the tab views after they were re-added. */
  raise(): void {
    if (this.view) this.d.parent.addChildView(this.view, this.d.insertIndex())
  }

  setVisible(v: boolean): void {
    this.view?.setVisible(v)
  }

  webContents(): Electron.WebContents | null {
    return this.view?.webContents ?? null
  }

  private async finish(destination: string): Promise<void> {
    const tabId = this.tabId
    const ses = this.ses
    if (!tabId || !ses || this.finishing) return
    this.finishing = true
    try {
      const target = this.d.targetSession(tabId)
      if (target) {
        const cookies = await ses.cookies.get({})
        let copied = 0
        for (const c of cookies) {
          try {
            await target.cookies.set(cookieSetDetails(c) as unknown as Electron.CookiesSetDetails)
            copied++
          } catch (e) {
            this.d.log?.(`[signin] cookie ${c.name}@${c.domain} not copied: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        await target.cookies.flushStore()
        this.d.log?.(`[signin] copied ${copied}/${cookies.length} cookies into the profile`)
      }
    } finally {
      this.close()
      this.d.onDone(tabId, destination)
    }
  }

  /** Cancel / tear down: the sign-in session is wiped and discarded. */
  close(): void {
    const view = this.view
    const ses = this.ses
    this.view = null
    this.ses = null
    this.tabId = null
    if (view) {
      try {
        this.d.parent.removeChildView(view)
      } catch {
        /* already detached */
      }
      if (!view.webContents.isDestroyed()) view.webContents.close()
    }
    if (ses) void ses.clearStorageData().catch(() => {})
  }
}
