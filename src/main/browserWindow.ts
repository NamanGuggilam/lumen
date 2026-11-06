import { BaseWindow, clipboard, nativeTheme, screen, WebContentsView, type BaseWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import type { CommandId } from '../shared/commands'
import type { EventChannel, EventMap, OverlayKind, OverlayShowPayload, Rect, UiState } from '../shared/ipc'
import type { ID, Tab, TabRuntime } from '../shared/model'
import { searchTemplate, type Settings } from '../shared/settings'
import { resolveInput } from '../shared/url'
import type { AppCore } from './core'
import { OverlayHost } from './overlayHost'
import { getSession } from './sessions'
import type { ShortcutDispatcher } from './shortcuts'
import type { LiveTab } from './views/liveTab'
import { ViewManager } from './views/viewManager'

const RENDERER_URL = process.env['ELECTRON_RENDERER_URL']

const IDLE_RUNTIME: TabRuntime = {
  live: false,
  loading: false,
  progress: 0,
  audible: false,
  muted: false,
  canGoBack: false,
  canGoForward: false,
  crashed: false,
}

function rendererEntry(view: WebContentsView, page: 'chrome' | 'overlay'): void {
  if (RENDERER_URL) void view.webContents.loadURL(`${RENDERER_URL}/${page}.html`)
  else void view.webContents.loadFile(join(__dirname, `../renderer/${page}.html`))
}

function platformWindowOptions(s: Settings): BaseWindowConstructorOptions {
  switch (process.platform) {
    case 'darwin':
      return {
        titleBarStyle: 'hiddenInset',
        trafficLightPosition: { x: 16, y: 20 }, // centred on the 52px sidebar header row
        vibrancy: s.appearance.glass.macVibrancy,
        visualEffectState: 'active',
        backgroundColor: '#00000000',
      }
    case 'win32':
      return {
        titleBarStyle: 'hidden',
        backgroundMaterial: s.appearance.glass.winMaterial,
        backgroundColor: '#00000000',
        autoHideMenuBar: true,
      }
    default:
      return { frame: false, autoHideMenuBar: true, backgroundColor: '#f2f3f5' }
  }
}

export interface WindowDeps {
  core: AppCore
  shortcuts: ShortcutDispatcher
  onClosed: () => void
}

export class BrowserWindowController {
  readonly win: BaseWindow
  readonly chrome: WebContentsView
  readonly overlay: WebContentsView
  readonly overlayHost: OverlayHost
  readonly views: ViewManager
  private readonly runtime = new Map<ID, TabRuntime>()
  private readonly livePartition = new Map<ID, string>()
  private readonly lastShownAt = new Map<ID, number>()
  /** Tabs whose next committed navigation came from typing (frecency bonus). */
  private readonly typedNav = new Set<ID>()
  private shownTabId: ID | null = null
  private broadcastQueued = false
  private readonly unsubs: (() => void)[] = []
  private discardTimer: NodeJS.Timeout
  private revealTimer: NodeJS.Timeout
  private hoverSince = 0

  readonly metrics = { lastOpenToPaintMs: -1, lastSnapshotMs: -1 }
  private pendingOpen: { seq: number; t0: number } | null = null

  constructor(private readonly deps: WindowDeps) {
    const core = deps.core
    const s = core.settings
    nativeTheme.themeSource = s.appearance.theme

    const b = core.session.bounds
    this.win = new BaseWindow({
      width: b?.width ?? 1320,
      height: b?.height ?? 860,
      ...(b ? { x: b.x, y: b.y } : {}),
      minWidth: 640,
      minHeight: 420,
      show: false,
      ...platformWindowOptions(s),
    })

    const uiPrefs = {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    }

    this.chrome = new WebContentsView({ webPreferences: uiPrefs })
    this.chrome.setBackgroundColor('#00000000')
    this.win.contentView.addChildView(this.chrome)

    this.overlay = new WebContentsView({ webPreferences: uiPrefs })
    this.overlay.setBackgroundColor('#00000000')
    this.win.contentView.addChildView(this.overlay)
    this.overlayHost = new OverlayHost(
      {
        setVisible: (v) => this.overlay.setVisible(v),
        getVisible: () => this.overlay.getVisible(),
        bringToFront: () => this.win.contentView.addChildView(this.overlay),
        focus: () => this.overlay.webContents.focus(),
      },
      () => {
        const lt = this.activeLive()
        return lt && !lt.runtime.crashed ? lt.wc : this.chrome.webContents
      },
    )

    this.views = new ViewManager(this.win.contentView, {
      onRuntime: (id, patch) => {
        const prev = this.runtime.get(id) ?? IDLE_RUNTIME
        this.runtime.set(id, { ...prev, ...patch, live: true })
        // Crash state only changes view visibility; relayout (never a re-entrant sync).
        if (patch.crashed !== undefined && patch.crashed !== prev.crashed) this.layout()
        this.broadcastState()
      },
      onMeta: (id, meta) => {
        if (!core.model.getTab(id)) return
        const patch = { ...meta }
        if (patch.title === '') delete patch.title
        core.model.updateTabMeta(id, patch)
      },
      onVisit: (id, url) => {
        const typed = this.typedNav.delete(id)
        core.recordVisit(url, core.model.getTab(id)?.title ?? '', typed)
      },
      onTitle: (_id, url, title) => core.updateHistoryTitle(url, title),
      onOpenWindow: (openerId, url, disposition) => {
        const opener = core.model.getTab(openerId)
        core.model.createTab({ spaceId: opener?.spaceId, url, activate: disposition !== 'background-tab' })
      },
      attachInput: (wc) => deps.shortcuts.attach(wc),
    })

    deps.shortcuts.attach(this.chrome.webContents)
    deps.shortcuts.attach(this.overlay.webContents)

    rendererEntry(this.chrome, 'chrome')
    rendererEntry(this.overlay, 'overlay')
    // Anything shown before the overlay page finished loading (e.g. the launch archive toast) would be lost.
    this.overlay.webContents.on('did-finish-load', () => {
      if (this.overlayHost.kind === 'toast') {
        this.overlayHost.close({ refocus: false })
        this.syncToast()
      } else if (this.overlayHost.isOpen) this.closeOverlay()
    })

    const saveBounds = () => {
      if (!this.win.isMinimized() && !this.win.isFullScreen()) core.updateSession({ bounds: this.win.getBounds() })
    }
    this.win.on('resize', () => {
      this.layout()
      saveBounds()
    })
    this.win.on('moved', saveBounds)
    this.win.on('focus', () => this.broadcastState())
    this.win.on('blur', () => this.broadcastState())

    this.unsubs.push(core.onChange(() => this.sync()))
    this.unsubs.push(
      core.onSettings((next, prev) => {
        if (next.appearance.theme !== prev.appearance.theme) nativeTheme.themeSource = next.appearance.theme
        this.layout()
      }),
    )

    this.discardTimer = setInterval(() => this.discardIdle(), 60_000)
    this.revealTimer = setInterval(() => this.pollReveal(), 50)

    this.win.on('closed', () => {
      clearInterval(this.discardTimer)
      clearInterval(this.revealTimer)
      for (const u of this.unsubs) u()
      this.views.destroyAll()
      for (const v of [this.chrome, this.overlay]) if (!v.webContents.isDestroyed()) v.webContents.close()
      deps.onClosed()
    })

    this.sync()
    this.chrome.webContents.once('did-finish-load', () => {
      this.win.show()
      this.focusPage()
    })
    if (process.env.LUMEN_DEVTOOLS) this.chrome.webContents.openDevTools({ mode: 'detach' })
  }

  private get core(): AppCore {
    return this.deps.core
  }

  get sidebar(): { width: number; collapsed: boolean } {
    return this.core.session.sidebar
  }

  activeTab(): Tab | null {
    const id = this.core.model.activeTabId
    return id ? (this.core.model.getTab(id) ?? null) : null
  }

  activeLive(): LiveTab | undefined {
    const id = this.core.model.activeTabId
    return id ? this.views.get(id) : undefined
  }

  focusedTabIds(): ID[] {
    return this.shownTabId ? [this.shownTabId] : []
  }

  audibleTabIds(): ID[] {
    return [...this.runtime].filter(([, r]) => r.audible).map(([id]) => id)
  }

  // ── view sync: model → native views ───────────────────────────────────────

  private syncing = false
  private syncAgain = false

  /** Make the native views match the model. Only the active tab is created (lazy restore). */
  sync(): void {
    // View creation and loadURL can emit model changes synchronously; never recurse.
    if (this.syncing) {
      this.syncAgain = true
      return
    }
    this.syncing = true
    try {
      do {
        this.syncAgain = false
        this.syncOnce()
      } while (this.syncAgain)
    } finally {
      this.syncing = false
    }
  }

  private syncOnce(): void {
    const model = this.core.model
    for (const id of this.views.liveIds()) {
      const tab = model.getTab(id)
      const partition = tab ? model.getSpace(tab.spaceId)?.partition : undefined
      // Gone, or moved to a Space with a different cookie jar → drop the view; it reloads on demand.
      if (!tab || partition !== this.livePartition.get(id)) this.dropView(id)
    }

    const active = this.activeTab()
    if (active) {
      const partition = model.getSpace(active.spaceId)!.partition
      if (!this.views.isLive(active.id)) {
        getSession(partition)
        // Record bookkeeping BEFORE creating the view: loadURL can emit events synchronously.
        this.livePartition.set(active.id, partition)
        this.runtime.set(active.id, { ...IDLE_RUNTIME, live: true })
        this.views.ensureLive(active, partition)
      }
      this.lastShownAt.set(active.id, Date.now())
    }
    const changed = (active?.id ?? null) !== this.shownTabId
    this.shownTabId = active?.id ?? null
    this.layout()
    if (changed && !this.overlayHost.isOpen) this.focusPage()
    this.syncToast()
    this.broadcastState()
  }

  // ── toasts: a small passive overlay, bottom-centre of the page card ───────

  toastRect(): Rect {
    const c = this.contentRect
    const w = Math.min(440, c.width)
    const h = 88 // card + room for its soft shadow
    return { x: Math.round(c.x + (c.width - w) / 2), y: c.y + c.height - h - 8, width: w, height: h }
  }

  /** Show toasts when nothing else is using the overlay layer; hide when none remain. */
  private syncToast(): void {
    const has = this.core.toasts.length > 0
    const k = this.overlayHost.kind
    if (has && k === null) {
      const seq = this.overlayHost.open('toast', { focus: false })
      this.layout()
      this.send(this.overlay, 'overlay:show', { kind: 'toast', seq, mode: 'navigate', url: '', contentRect: { ...this.toastRect(), x: 0, y: 0 }, style: 'solid' })
    } else if (!has && k === 'toast') {
      this.send(this.overlay, 'overlay:hide')
      this.overlayHost.close({ refocus: false })
      this.layout()
    }
  }

  private dropView(id: ID): void {
    this.views.discard(id)
    this.runtime.delete(id)
    this.livePartition.delete(id)
    this.lastShownAt.delete(id)
  }

  /** Free memory: discard background tabs not shown for `tabs.discardAfterMin` (never audible ones). */
  private discardIdle(): void {
    const mins = this.core.settings.tabs.discardAfterMin
    if (mins == null) return
    const cutoff = Date.now() - mins * 60_000
    for (const id of this.views.liveIds()) {
      if (id === this.shownTabId || this.runtime.get(id)?.audible) continue
      if ((this.lastShownAt.get(id) ?? 0) < cutoff) this.dropView(id)
    }
    this.broadcastState()
  }

  private focusPage(): void {
    const lt = this.activeLive()
    if (lt && !lt.runtime.crashed) lt.wc.focus()
    else this.chrome.webContents.focus()
  }

  // ── layout ────────────────────────────────────────────────────────────────

  /**
   * The page's native view rect: inside the floating card the chrome renderer draws
   * (inset from the window edges, 1px hairline border). Mirrors `.page-card` in chrome.css.
   */
  get contentRect(): Rect {
    const { width, height } = this.win.getContentBounds()
    const a = this.core.settings.appearance
    const inset = a.pageInset
    const border = inset > 0 ? 1 : 0
    const side = this.core.settings.sidebar.side
    const sw = this.sidebar.collapsed ? 0 : Math.round(this.sidebar.width)
    // Card edges in window coords. Next to the sidebar the card sits flush (the sidebar's own padding is the gap).
    const left = side === 'left' ? (sw ? sw : inset) : inset
    const right = side === 'left' ? width - inset : sw ? width - sw : width - inset
    return {
      x: left + border,
      y: inset + border,
      width: Math.max(0, right - left - 2 * border),
      height: Math.max(0, height - 2 * inset - 2 * border),
    }
  }

  /** Inner corner radius of the page view (card radius minus its hairline). */
  get pageRadius(): number {
    const a = this.core.settings.appearance
    return a.pageInset > 0 ? Math.max(0, a.radius - 1) : 0
  }

  layout(): void {
    const { width, height } = this.win.getContentBounds()
    const full = { x: 0, y: 0, width, height }
    this.chrome.setBounds(full)
    const k = this.overlayHost.kind
    this.overlay.setBounds(k === 'sidebar' ? this.floatingSidebarRect() : k === 'toast' ? this.toastRect() : full)
    if (process.platform === 'darwin')
      this.win.setWindowButtonVisibility(!this.sidebar.collapsed || this.overlayHost.kind === 'sidebar')
    this.views.show(this.shownTabId ? [{ id: this.shownTabId, rect: this.contentRect }] : [], this.pageRadius)
  }

  setSidebar(patch: { width?: number; collapsed?: boolean }): void {
    const next = { ...this.sidebar }
    if (patch.width !== undefined) next.width = Math.min(480, Math.max(180, patch.width))
    if (patch.collapsed !== undefined) next.collapsed = patch.collapsed
    this.core.updateSession({ sidebar: next })
    this.layout()
    this.broadcastState()
  }

  // ── state ─────────────────────────────────────────────────────────────────

  snapshot(): UiState {
    const m = this.core.model
    return {
      platform: process.platform,
      settings: this.core.settings,
      sidebar: { ...this.sidebar },
      spaces: [...m.spaces],
      folders: [...m.folders],
      tabs: m.tabs.map((t) => ({ ...t, ...(this.runtime.get(t.id) ?? IDLE_RUNTIME) })),
      activeSpaceId: m.activeSpaceId ?? '',
      activeTabId: m.activeTabId,
      toasts: this.core.toasts,
      // Phase 2.75 placeholders until the edge/panel/split modules are integrated
      edges: {
        left: { mode: 'pinned', width: this.sidebar.width, visible: !this.sidebar.collapsed, floating: false },
        right: { mode: 'auto', width: this.core.settings.rightPanel.width, visible: false, floating: false },
      },
      panels: [],
      activePanelId: null,
      nowPlaying: null,
      split: null,
      focusMode: false,
    }
  }

  send<C extends EventChannel>(target: WebContentsView, channel: C, data?: EventMap[C]): void {
    if (!target.webContents.isDestroyed()) target.webContents.send(channel, data)
  }

  broadcastState(): void {
    if (this.broadcastQueued) return
    this.broadcastQueued = true
    setImmediate(() => {
      this.broadcastQueued = false
      if (this.win.isDestroyed()) return
      const st = this.snapshot()
      this.send(this.chrome, 'state:update', st)
      this.send(this.overlay, 'state:update', st)
    })
  }

  // ── collapsed sidebar: hover-reveal ───────────────────────────────────────

  /** Where the floating sidebar sits, in window coordinates. */
  floatingSidebarRect(): Rect {
    const { width, height } = this.win.getContentBounds()
    const w = Math.min(Math.round(this.sidebar.width), width)
    return { x: this.core.settings.sidebar.side === 'left' ? 0 : width - w, y: 0, width: w, height }
  }

  /** While collapsed, resting the cursor on the sidebar edge (6px) for 150ms slides it out. */
  private pollReveal(): void {
    const busy = this.overlayHost.isOpen && this.overlayHost.kind !== 'toast'
    if (!this.sidebar.collapsed || busy || !this.win.isFocused()) {
      this.hoverSince = 0
      return
    }
    const p = screen.getCursorScreenPoint()
    const b = this.win.getContentBounds()
    const fromEdge = this.core.settings.sidebar.side === 'left' ? p.x - b.x : b.x + b.width - p.x
    const inside = p.y >= b.y && p.y <= b.y + b.height && fromEdge >= 0 && fromEdge <= 6
    if (!inside) {
      this.hoverSince = 0
      return
    }
    if (!this.hoverSince) this.hoverSince = Date.now()
    else if (Date.now() - this.hoverSince >= 150) {
      this.hoverSince = 0
      this.openOverlay('sidebar')
    }
  }

  // ── overlay ───────────────────────────────────────────────────────────────

  openOverlay(kind: OverlayKind, mode: OverlayShowPayload['mode'] = 'navigate'): void {
    const t0 = performance.now()
    const style = this.core.settings.appearance.glass.overlayStyle
    const live = this.activeLive()
    let contentRect = this.contentRect
    // Region of the page (page-view coordinates) to capture behind the overlay.
    let capture: Rect | undefined
    if (kind === 'sidebar') {
      const f = this.floatingSidebarRect()
      this.overlay.setBounds(f) // only the sidebar strip: the page stays fully interactive
      capture = { x: f.x - contentRect.x, y: 0, width: f.width, height: f.height }
      contentRect = { x: 0, y: 0, width: f.width, height: f.height }
    }
    const seq = this.overlayHost.open(kind)
    this.pendingOpen = { seq, t0 }
    this.layout()
    const url = mode === 'navigate' ? (this.activeTab()?.url ?? '') : ''
    this.send(this.overlay, 'overlay:show', { kind, seq, mode, url, contentRect, style })
    if (style === 'glass' && live && !live.runtime.crashed) void this.sendSnapshot(live, seq, contentRect, capture)
  }

  closeOverlay(): void {
    this.pendingOpen = null
    const wasToast = this.overlayHost.kind === 'toast'
    this.send(this.overlay, 'overlay:hide')
    this.overlayHost.close({ refocus: !wasToast })
    this.layout() // restores full-window overlay bounds and traffic-light visibility
    if (!wasToast) this.syncToast() // a toast that stepped aside comes back
  }

  overlayPainted(seq: number): void {
    if (this.pendingOpen?.seq !== seq) return
    this.metrics.lastOpenToPaintMs = performance.now() - this.pendingOpen.t0
    this.pendingOpen = null
  }

  private async sendSnapshot(live: LiveTab, seq: number, rect: Rect, capture?: Rect): Promise<void> {
    const t0 = performance.now()
    try {
      const img = await (capture ? live.wc.capturePage(capture) : live.wc.capturePage())
      if (seq !== this.overlayHost.currentSeq || !this.overlayHost.isOpen) return
      const { width } = img.getSize()
      const scale = this.core.settings.appearance.glass.snapshotScale
      const small = img.resize({ width: Math.max(16, Math.round(width * scale)), quality: 'good' })
      const dataUrl = `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`
      this.metrics.lastSnapshotMs = performance.now() - t0
      this.send(this.overlay, 'overlay:snapshot', { seq, dataUrl, rect })
    } catch {
      // capture can fail mid-navigation; the overlay stays on its tinted fallback
    }
  }

  // ── intents ───────────────────────────────────────────────────────────────

  navigate(input: string, opts: { newTab?: boolean; tabId?: ID } = {}): void {
    const r = resolveInput(input, searchTemplate(this.core.settings))
    const model = this.core.model
    if (opts.newTab || !model.activeTabId) {
      const tab = model.createTab({ url: r.url })
      this.typedNav.add(tab.id)
      return
    }
    const id = opts.tabId ?? model.activeTabId!
    this.typedNav.add(id)
    model.updateTabMeta(id, { url: r.url })
    const lt = this.views.get(id)
    if (lt) lt.navigate(r.url)
  }

  liveOrActive(tabId?: ID): LiveTab | undefined {
    return tabId ? this.views.get(tabId) : this.activeLive()
  }

  reload(tabId?: ID, hard = false): void {
    const lt = this.liveOrActive(tabId)
    lt?.reload(hard, this.core.model.getTab(lt.id)?.url)
  }

  returnHome(tabId: ID): void {
    const url = this.core.model.returnHome(tabId)
    this.core.model.activateTab(tabId)
    this.views.get(tabId)?.navigate(url)
  }

  setMuted(tabId: ID, muted: boolean): void {
    this.views.get(tabId)?.setMuted(muted)
  }

  run(id: CommandId): void {
    const model = this.core.model
    const live = this.activeLive()
    const wc = live?.wc
    if (id.startsWith('space.')) {
      model.activateSpaceByIndex(Number(id.slice(6)) - 1)
      return
    }
    switch (id) {
      case 'tab.new':
        return this.openOverlay('url', 'newTab')
      case 'tab.close':
        if (model.activeTabId) model.closeTab(model.activeTabId)
        return
      case 'tab.reopen':
        model.reopenClosedTab()
        return
      case 'tab.next':
      case 'tab.prev': {
        const space = model.activeSpaceId
        if (!space) return
        const order = model.visualOrder(space)
        if (order.length < 2) return
        const i = order.indexOf(model.activeTabId ?? '')
        const next = order[(i + (id === 'tab.next' ? 1 : order.length - 1)) % order.length]!
        model.activateTab(next)
        return
      }
      case 'urlBar.open':
        if (this.overlayHost.kind === 'url') return this.closeOverlay()
        return this.openOverlay('url', model.activeTabId ? 'navigate' : 'newTab')
      case 'url.copy': {
        const t = this.activeTab()
        if (t) clipboard.writeText(t.url)
        return
      }
      case 'nav.back':
        return live?.back()
      case 'nav.forward':
        return live?.forward()
      case 'nav.reload':
        return this.reload()
      case 'nav.hardReload':
        return this.reload(undefined, true)
      case 'sidebar.toggle':
        return this.setSidebar({ collapsed: !this.sidebar.collapsed })
      case 'zoom.in':
        if (wc) wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 5))
        return
      case 'zoom.out':
        if (wc) wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -4))
        return
      case 'zoom.reset':
        wc?.setZoomLevel(0)
        return
      case 'page.print':
        wc?.print()
        return
      case 'page.devtools':
        wc?.openDevTools({ mode: 'detach' })
        return
    }
  }

  windowControl(action: 'minimize' | 'maximize' | 'close'): void {
    if (action === 'minimize') this.win.minimize()
    else if (action === 'close') this.win.close()
    else if (this.win.isMaximized()) this.win.unmaximize()
    else this.win.maximize()
  }

  isUiSender(sender: Electron.WebContents): boolean {
    return sender === this.chrome.webContents || sender === this.overlay.webContents
  }
}
