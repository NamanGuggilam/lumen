/**
 * Built-in passwords, window side: decides when to show the account picker under a sign-in field and the
 * "Save password?" card, and performs fills. Electron-free (the window passes small adapters) so it is unit-tested.
 *
 * Rules:
 * - Only the active tab's main frame counts; the origin is the frame's real URL (from main), never the page's say-so.
 * - A fill goes only to a tab whose current origin is the login's origin.
 * - Nothing is offered for saving in Incognito Spaces, for "Never" sites, or when the setting is off.
 * - The pending password lives in memory only, until you answer or it expires.
 */
import type { PwFieldMsg, PwFillMsg, PwSubmitMsg } from '../../shared/passwordChannels'
import { cleanEntry, loginOrigin, loginSite, type AutofillCard, type LoginEntry } from '../../shared/passwords'
import type { Rect } from '../../shared/ipc'
import type { PasswordStore, SaveOutcome } from './store'

export type { AutofillCard }

export interface AutofillDeps {
  store: PasswordStore
  settings(): { autofill: boolean; offerToSave: boolean }
  activeTabId(): string | null
  isPrivateTab(tabId: string): boolean
  /** The tab page's current URL (main-side truth). */
  tabUrl(tabId: string): string | null
  /** Page view bounds in window coordinates and its zoom factor. */
  tabGeometry(tabId: string): { bounds: Rect; zoom: number } | null
  contentRect(): Rect
  /** Show / move the card (the window opens the overlay layer if it is free). Returns false if the layer is busy. */
  show(card: AutofillCard, rect: Rect): boolean
  hide(): void
  fill(tabId: string, msg: PwFillMsg): void
  toast(text: string): void
  now(): number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(t: unknown): void
}

/** Card geometry (window px). */
export const AUTOFILL_LAYOUT = {
  fillWidth: 300,
  rowHeight: 40,
  maxRows: 4,
  /** Card chrome: padding, footer ("Manage passwords"), shadow room. */
  fillExtra: 64,
  saveWidth: 360,
  saveHeight: 176,
  gap: 4,
  /** Blur → hide, unless the card took the click first. */
  blurHideMs: 400,
  /** An unanswered "Save password?" card goes away after this. */
  saveExpireMs: 120_000,
  /** After a fill, the page's own focus change doesn't reopen the picker for this long. */
  afterFillQuietMs: 1500,
}

export class AutofillController {
  private state: { kind: 'fill'; tabId: string; origin: string; ids: Set<string> } | { kind: 'save'; tabId: string; entry: LoginEntry; outcome: SaveOutcome } | null = null
  private blurTimer: unknown = null
  private expireTimer: unknown = null
  private quiet: { tabId: string; until: number } | null = null

  constructor(private readonly d: AutofillDeps) {}

  get showing(): 'fill' | 'save' | null {
    return this.state?.kind ?? null
  }

  field(tabId: string, msg: PwFieldMsg): void {
    if (msg.kind === 'blur') {
      if (this.state?.kind === 'fill' && this.state.tabId === tabId) this.scheduleBlurHide()
      return
    }
    if (msg.kind === 'input') {
      if (this.state?.kind === 'fill' && this.state.tabId === tabId) this.close()
      return
    }
    if (!this.d.settings().autofill || this.d.activeTabId() !== tabId || this.state?.kind === 'save') return
    if (this.quiet?.tabId === tabId && this.d.now() < this.quiet.until) return
    const origin = loginOrigin(this.d.tabUrl(tabId) ?? '')
    if (!origin || !this.d.store.available) return
    const accounts = this.d.store.forOrigin(origin)
    if (!accounts.length) return this.closeIf('fill')
    const g = this.d.tabGeometry(tabId)
    if (!g) return
    this.cancelBlur()
    const L = AUTOFILL_LAYOUT
    const c = this.d.contentRect()
    const rows = Math.min(accounts.length, L.maxRows)
    const width = Math.min(Math.max(L.fillWidth, msg.rect.width * g.zoom), c.width)
    const height = rows * L.rowHeight + L.fillExtra
    let x = Math.round(g.bounds.x + msg.rect.x * g.zoom)
    let y = Math.round(g.bounds.y + (msg.rect.y + msg.rect.height) * g.zoom + L.gap)
    x = Math.max(c.x, Math.min(x, c.x + c.width - width))
    if (y + height > c.y + c.height) y = Math.max(c.y, Math.round(g.bounds.y + msg.rect.y * g.zoom - height - L.gap)) // no room below: above the field
    const shown = this.d.show({ mode: 'fill', site: loginSite(origin), accounts: accounts.map((a) => ({ id: a.id, username: a.username })) }, { x, y, width, height })
    if (shown) this.state = { kind: 'fill', tabId, origin, ids: new Set(accounts.map((a) => a.id)) }
  }

  submitted(tabId: string, msg: PwSubmitMsg): void {
    const s = this.d.settings()
    if (!s.offerToSave || this.d.isPrivateTab(tabId) || !this.d.store.available) return
    const entry = cleanEntry({ url: this.d.tabUrl(tabId) ?? '', username: msg.username, password: msg.password })
    if (!entry || this.d.store.isNever(entry.origin)) return
    const outcome = this.d.store.preview(entry)
    if (outcome === 'same') {
      const hit = this.d.store.forOrigin(entry.origin).find((l) => l.username === entry.username)
      if (hit) this.d.store.markUsed(hit.id)
      return
    }
    if (this.d.activeTabId() !== tabId) return
    this.cancelBlur()
    const L = AUTOFILL_LAYOUT
    const c = this.d.contentRect()
    const width = Math.min(L.saveWidth, c.width)
    const shown = this.d.show({ mode: 'save', site: loginSite(entry.origin), username: entry.username, update: outcome === 'updated' }, { x: c.x + c.width - width - 8, y: c.y + 8, width, height: L.saveHeight })
    if (!shown) return
    this.state = { kind: 'save', tabId, entry, outcome }
    this.clearExpire()
    this.expireTimer = this.d.setTimer(() => this.closeIf('save'), L.saveExpireMs)
  }

  /** The owner picked an account in the card. */
  pick(id: string): void {
    const st = this.state
    if (st?.kind !== 'fill' || !st.ids.has(id)) return
    this.close()
    // The page may have navigated since the card opened: fill only the login's own origin.
    if (loginOrigin(this.d.tabUrl(st.tabId) ?? '') !== st.origin) return
    const login = this.d.store.get(id)
    const password = login && login.origin === st.origin ? this.d.store.password(id) : null
    if (!login || password === null) return
    this.quiet = { tabId: st.tabId, until: this.d.now() + AUTOFILL_LAYOUT.afterFillQuietMs }
    this.d.fill(st.tabId, { username: login.username, password })
    this.d.store.markUsed(id)
  }

  answer(decision: 'save' | 'never' | 'dismiss'): void {
    const st = this.state
    if (st?.kind !== 'save') return
    this.close()
    if (decision === 'save') {
      this.d.store.save(st.entry)
      this.d.toast(st.outcome === 'updated' ? 'Password updated' : 'Password saved')
    } else if (decision === 'never') this.d.store.setNever(st.entry.origin, true)
  }

  /** The card's own focus arrived (a click on it): keep it. */
  cardFocused(): void {
    this.cancelBlur()
  }

  /** The active tab changed or its page navigated away. */
  tabChanged(activeTabId: string | null): void {
    if (this.state && this.state.tabId !== activeTabId) this.close()
  }
  navigated(tabId: string): void {
    if (this.state?.kind === 'fill' && this.state.tabId === tabId) this.close()
  }

  /** The window closed the overlay for its own reasons (Esc, another overlay). */
  dropped(): void {
    this.state = null
    this.cancelBlur()
    this.clearExpire()
  }

  close(): void {
    if (!this.state) return
    this.dropped()
    this.d.hide()
  }

  private closeIf(kind: 'fill' | 'save'): void {
    if (this.state?.kind === kind) this.close()
  }
  private scheduleBlurHide(): void {
    this.cancelBlur()
    this.blurTimer = this.d.setTimer(() => {
      this.blurTimer = null
      this.closeIf('fill')
    }, AUTOFILL_LAYOUT.blurHideMs)
  }
  private cancelBlur(): void {
    if (this.blurTimer !== null) this.d.clearTimer(this.blurTimer)
    this.blurTimer = null
  }
  private clearExpire(): void {
    if (this.expireTimer !== null) this.d.clearTimer(this.expireTimer)
    this.expireTimer = null
  }
}
