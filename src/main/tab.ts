import { WebContentsView, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import type { TabState } from '../shared/ipc'

export interface TabOptions {
  url: string
  partition: string
  onChange: (tab: Tab) => void
  onOpenWindow: (url: string) => void
  /** Called for every keyDown so window-level shortcuts work while a page is focused. */
  onInput: (wc: WebContents) => void
}

/** One browser tab = one WebContentsView. */
export class Tab {
  readonly id = randomUUID()
  readonly view: WebContentsView
  state: TabState

  constructor(private readonly opts: TabOptions) {
    this.view = new WebContentsView({
      webPreferences: {
        partition: opts.partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        // no preload: web pages get no bridge into the browser
      },
    })
    this.view.setBackgroundColor('#ffffff')
    this.state = {
      id: this.id,
      url: opts.url,
      title: '',
      loading: false,
      progress: 0,
      canGoBack: false,
      canGoForward: false,
      crashed: false,
    }
    this.wire()
    opts.onInput(this.wc)
    void this.wc.loadURL(opts.url).catch(() => {})
  }

  get wc(): WebContents {
    return this.view.webContents
  }

  private set(patch: Partial<TabState>): void {
    this.state = { ...this.state, ...patch }
    this.opts.onChange(this)
  }

  private navFlags(): Partial<TabState> {
    const h = this.wc.navigationHistory
    return { canGoBack: h.canGoBack(), canGoForward: h.canGoForward(), url: this.wc.getURL() || this.state.url }
  }

  private wire(): void {
    const wc = this.wc
    wc.on('did-start-loading', () => this.set({ loading: true, progress: 0.1, crashed: false }))
    wc.on('did-navigate', () => this.set({ ...this.navFlags(), progress: Math.max(this.state.progress, 0.3) }))
    wc.on('did-navigate-in-page', () => this.set(this.navFlags()))
    wc.on('dom-ready', () => this.set({ progress: Math.max(this.state.progress, 0.7) }))
    wc.on('did-stop-loading', () => this.set({ ...this.navFlags(), loading: false, progress: 1 }))
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      // -3 = ABORTED (e.g. a new navigation replaced this one); not an error to show.
      if (isMainFrame && code !== -3) this.set({ loading: false, progress: 1 })
    })
    wc.on('page-title-updated', (_e, title) => this.set({ title }))
    wc.on('page-favicon-updated', (_e, favicons) => this.set({ favicon: favicons[0] }))
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') this.set({ crashed: true, loading: false })
    })
    wc.setWindowOpenHandler(({ url }) => {
      this.opts.onOpenWindow(url)
      return { action: 'deny' }
    })
  }

  navigate(url: string): void {
    void this.wc.loadURL(url).catch(() => {})
  }

  back(): void {
    if (this.wc.navigationHistory.canGoBack()) this.wc.navigationHistory.goBack()
  }

  forward(): void {
    if (this.wc.navigationHistory.canGoForward()) this.wc.navigationHistory.goForward()
  }

  reload(hard = false): void {
    if (this.state.crashed) {
      this.set({ crashed: false })
      void this.wc.loadURL(this.state.url).catch(() => {})
      return
    }
    hard ? this.wc.reloadIgnoringCache() : this.wc.reload()
  }

  stop(): void {
    this.wc.stop()
  }

  destroy(): void {
    if (!this.wc.isDestroyed()) this.wc.close()
  }
}
