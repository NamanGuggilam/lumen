import { BaseWindow, clipboard, nativeTheme, WebContentsView, type BaseWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import type { CommandId } from '../shared/commands'
import type { EventChannel, EventMap, OverlayKind, Rect, UiState } from '../shared/ipc'
import { searchTemplate, type Settings } from '../shared/settings'
import { resolveInput } from '../shared/url'
import { OverlayHost } from './overlayHost'
import type { ShortcutDispatcher } from './shortcuts'
import { getSession } from './sessions'
import { Tab } from './tab'

const RENDERER_URL = process.env['ELECTRON_RENDERER_URL']

function rendererEntry(view: WebContentsView, page: 'chrome' | 'overlay'): void {
  if (RENDERER_URL) void view.webContents.loadURL(`${RENDERER_URL}/${page}.html`)
  else void view.webContents.loadFile(join(__dirname, `../renderer/${page}.html`))
}

function platformWindowOptions(s: Settings): BaseWindowConstructorOptions {
  switch (process.platform) {
    case 'darwin':
      return {
        titleBarStyle: 'hiddenInset',
        trafficLightPosition: { x: 16, y: 17 },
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
  getSettings: () => Settings
  shortcuts: ShortcutDispatcher
  startUrl: string
  onClosed: () => void
}

export class BrowserWindowController {
  readonly win: BaseWindow
  readonly chrome: WebContentsView
  readonly overlay: WebContentsView
  readonly overlayHost: OverlayHost
  tab: Tab | null = null
  sidebar: { width: number; collapsed: boolean }

  /** Instrumentation for the overlay latency budget (read by tests and dev logs). */
  readonly metrics = { lastOpenToPaintMs: -1, lastSnapshotMs: -1 }
  private pendingOpen: { seq: number; t0: number } | null = null
  private broadcastQueued = false

  constructor(private readonly deps: WindowDeps) {
    const s = deps.getSettings()
    this.sidebar = { width: s.sidebar.width, collapsed: s.sidebar.collapsed }
    nativeTheme.themeSource = s.appearance.theme

    this.win = new BaseWindow({
      width: 1320,
      height: 860,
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

    getSession('persist:space-default') // apply permission policy before the tab's first request
    this.tab = new Tab({
      url: deps.startUrl,
      partition: 'persist:space-default',
      onChange: () => this.broadcastState(),
      onOpenWindow: (url) => this.tab?.navigate(url),
      onInput: (wc) => deps.shortcuts.attach(wc),
    })
    this.win.contentView.addChildView(this.tab.view)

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
      () => (this.tab && !this.tab.state.crashed ? this.tab.wc : this.chrome.webContents),
    )

    deps.shortcuts.attach(this.chrome.webContents)
    deps.shortcuts.attach(this.overlay.webContents)

    rendererEntry(this.chrome, 'chrome')
    rendererEntry(this.overlay, 'overlay')

    this.win.on('resize', () => this.layout())
    this.win.on('closed', () => {
      this.tab?.destroy()
      for (const v of [this.chrome, this.overlay]) if (!v.webContents.isDestroyed()) v.webContents.close()
      deps.onClosed()
    })

    this.layout()
    this.chrome.webContents.once('did-finish-load', () => {
      this.win.show()
      this.tab?.wc.focus()
    })
    if (process.env.LUMEN_DEVTOOLS) this.chrome.webContents.openDevTools({ mode: 'detach' })
  }

  // ── layout ────────────────────────────────────────────────────────────────

  /** The page area in window coordinates. Computed here (not measured in the renderer) so resize never lags a frame. */
  get contentRect(): Rect {
    const { width, height } = this.win.getContentBounds()
    const side = this.deps.getSettings().sidebar.side
    const sw = this.sidebar.collapsed ? 0 : Math.round(this.sidebar.width)
    return { x: side === 'left' ? sw : 0, y: 0, width: Math.max(0, width - sw), height }
  }

  layout(): void {
    const { width, height } = this.win.getContentBounds()
    const full = { x: 0, y: 0, width, height }
    this.chrome.setBounds(full)
    this.overlay.setBounds(full)
    if (this.tab) {
      this.tab.view.setBounds(this.contentRect)
      this.tab.view.setVisible(!this.tab.state.crashed)
    }
  }

  setSidebar(patch: { width?: number; collapsed?: boolean }): void {
    if (patch.width !== undefined) this.sidebar.width = Math.min(480, Math.max(180, patch.width))
    if (patch.collapsed !== undefined) this.sidebar.collapsed = patch.collapsed
    this.layout()
    this.broadcastState()
  }

  // ── state ─────────────────────────────────────────────────────────────────

  snapshot(): UiState {
    return {
      platform: process.platform,
      tab: this.tab?.state ?? null,
      sidebar: { ...this.sidebar },
      settings: this.deps.getSettings(),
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
      if (this.tab) this.tab.view.setVisible(!this.tab.state.crashed)
      const st = this.snapshot()
      this.send(this.chrome, 'state:update', st)
      this.send(this.overlay, 'state:update', st)
    })
  }

  // ── overlay ───────────────────────────────────────────────────────────────

  openOverlay(kind: OverlayKind): void {
    const t0 = performance.now()
    const style = this.deps.getSettings().appearance.glass.overlayStyle
    const seq = this.overlayHost.open(kind)
    this.pendingOpen = { seq, t0 }
    const contentRect = this.contentRect
    this.send(this.overlay, 'overlay:show', { kind, seq, url: this.tab?.state.url ?? '', contentRect, style })
    if (style === 'glass' && this.tab && !this.tab.state.crashed) void this.sendSnapshot(seq, contentRect)
  }

  closeOverlay(): void {
    this.pendingOpen = null
    this.send(this.overlay, 'overlay:hide')
    this.overlayHost.close()
  }

  /** Renderer reports the frame where the overlay first painted. */
  overlayPainted(seq: number): void {
    if (this.pendingOpen?.seq !== seq) return
    this.metrics.lastOpenToPaintMs = performance.now() - this.pendingOpen.t0
    this.pendingOpen = null
    if (RENDERER_URL) console.log(`[overlay] open→paint ${this.metrics.lastOpenToPaintMs.toFixed(1)}ms`)
  }

  private async sendSnapshot(seq: number, rect: Rect): Promise<void> {
    const tab = this.tab
    if (!tab) return
    const t0 = performance.now()
    try {
      const img = await tab.wc.capturePage()
      if (seq !== this.overlayHost.currentSeq || !this.overlayHost.isOpen) return
      const { width } = img.getSize()
      const scale = this.deps.getSettings().appearance.glass.snapshotScale
      const small = img.resize({ width: Math.max(16, Math.round(width * scale)), quality: 'good' })
      const dataUrl = `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`
      this.metrics.lastSnapshotMs = performance.now() - t0
      if (RENDERER_URL) console.log(`[overlay] snapshot ${this.metrics.lastSnapshotMs.toFixed(1)}ms @ ${small.getSize().width}px`)
      this.send(this.overlay, 'overlay:snapshot', { seq, dataUrl, rect })
    } catch {
      // capture can fail mid-navigation; the overlay just stays on its tinted fallback
    }
  }

  // ── commands ──────────────────────────────────────────────────────────────

  navigate(input: string): void {
    if (!this.tab) return
    const r = resolveInput(input, searchTemplate(this.deps.getSettings()))
    this.tab.navigate(r.url)
  }

  run(id: CommandId): void {
    const tab = this.tab
    const wc = tab?.wc
    switch (id) {
      case 'urlBar.open':
        return this.overlayHost.kind === 'url' ? this.closeOverlay() : this.openOverlay('url')
      case 'url.copy':
        if (tab) clipboard.writeText(tab.state.url)
        return
      case 'nav.back':
        return tab?.back()
      case 'nav.forward':
        return tab?.forward()
      case 'nav.reload':
        return tab?.reload()
      case 'nav.hardReload':
        return tab?.reload(true)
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
    else this.win.isMaximized() ? this.win.unmaximize() : this.win.maximize()
  }

  isUiSender(sender: Electron.WebContents): boolean {
    return sender === this.chrome.webContents || sender === this.overlay.webContents
  }
}
