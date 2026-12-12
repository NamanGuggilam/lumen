import { nextWindowStyle } from '../shared/theme'
import { applyClipRead, clipIsStale, clipPickerScript, clipReadScript, clipText, MAX_CLIP_SELECTOR, MAX_CLIPPINGS, sameClipPage, type Clipping } from '../shared/clippings'
import { readClipInBackground } from './clippings/backgroundRead'
import { arxivHtmlUrl, paperModeScript } from '../shared/paperMode'
import { randomUUID } from 'node:crypto'
import { addScene, makeScene } from '../shared/scenes'
import { CLAUDE_PAGE_MAX_CHARS, CLAUDE_PANEL_ID, CLAUDE_URL, myNoteSnippet, myNoteTitle, noteKey, notePreview, type NotesUiState, type NotesView } from '../shared/notes'
/** A copy of the clipboard that can be written back (items from read() can't be written directly). */
async function snapshotClipboard(): Promise<Electron.ClipboardItem[] | null> {
  try {
    const items = await clipboard.read()
    return await Promise.all(
      items.map(async (it) => {
        const parts: Record<string, Blob | string> = {}
        for (const t of it.types) {
          const v = await it.getType(t).catch(() => null)
          if (v instanceof Blob || typeof v === 'string') parts[t] = v
        }
        return new ClipboardItem(parts)
      }),
    )
  } catch {
    return null
  }
}
/** Find bar card (window px): size and distance from the page card's top-right corner. */
const FIND_BAR = { width: 380, height: 64, margin: 8 }
/** Isolated world Lumen uses to read a page's text (never the page's own world). */
const LUMEN_READ_WORLD = 1002
/** Isolated world for ⌘T's "In open pages" text search (1004 = page language, 1005 = panel paint probe). */
const PAGE_SEARCH_WORLD = 1006
/** Isolated world for the sidebar's page outline. */
const PAGE_OUTLINE_WORLD = 1007
/** Paper mode (shared/paperMode.ts): hover cards for citations and equation numbers. */
const PAPER_WORLD = 1008
/** Live clippings (shared/clippings.ts): the picker and the reads. */
const CLIP_WORLD = 1009
/** Open tabs are read for their clippings this often. */
const CLIP_TICK_MS = 60_000
/** Zen's music: when play is pressed after the music panel starts loading (it stops trying once something plays). */
const ZEN_MUSIC_TRIES_MS = [1500, 4000, 8000, 14000]
/** History rows scanned for the sidebar's "Continue" list (most are filtered out as open or repeated). */
const RECENT_SCAN = 40
/** How long a shown panel view gets to produce one animation frame before it counts as not drawing. */
const PANEL_PAINT_MS = 700
/** Waiting for claude.ai's message box: tries × interval. */
const CLAUDE_BOX_WAIT_TRIES = 40
const CLAUDE_BOX_WAIT_MS = 250
const CLAUDE_CLIPBOARD_RESTORE_MS = 1000
import { AutofillController, type AutofillCard } from './passwords/autofillController'
import { PW_FILL_CHANNEL, type PwFieldMsg, type PwSubmitMsg } from '../shared/passwordChannels'
import { app, BaseWindow, clipboard, ClipboardItem, dialog, Menu, webContents, nativeTheme, screen, systemPreferences, WebContentsView, type BaseWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs'
import type { CommandId } from '../shared/commands'
import type { EventChannel, EventMap, MenuSpec, OverlayKind, OverlayShowPayload, Rect, UiState } from '../shared/ipc'
import { showsCard, type EdgeSide, type EdgeView, type ID, type PanelDef, type SplitLayout, type Tab, type TabRuntime } from '../shared/model'
import { recoverOnCrash } from './net/uiRecovery'
import { HISTORY_PANEL_MAX, PANEL_RAIL_WIDTH, panelFrameRect, railFrameRect, smallerPanelSize, webRectFor as panelWebRect, type PanelSize } from '../shared/panels'
import { searchTemplate, type Settings } from '../shared/settings'
import { buildPageMenu, type PageMenuAction, type PageMenuParams } from './pageMenu'
import { isTranslatedUrl, originalUrl, translatedUrl } from '../shared/translate'
import { systemLanguages } from './compat/languages'
import { closeMs, motionScale, openMs, reducedMotion } from '../shared/motion'
import type { PaletteAction } from '../shared/palette'
import { SPACE_PALETTE } from '../shared/model'
import { resolveInput } from '../shared/url'
import type { AppCore } from './core'
import { EdgeController } from './edge/edgeController'
import { NAV_SWIPE, type NavSwipeMsg } from '../shared/navSwipe'
import { addPane, edgeDropTarget, gridRows, placePanes, removePane, resize as resizeSplit, resizeRows, sanitize, swap as swapSplit, EDGE_FRACTION, MAX_PANES } from './split/layout'
import { notifyTabsSynced } from './extensions/tabHook'
import { controlMedia } from './media/nextTrack'
import { NowPlayingHub } from './media/nowPlayingHub'
import { webContentsTarget } from './media/webContentsTarget'
import { ModelError } from './model'
import { createElectronPanelFactories } from './panels/electronViews'
import { PanelHost } from './panels/panelHost'
import { OverlayHost } from './overlayHost'
import { WindowPermissions } from './privacy/windowPermissions'
import { askSiteMedia, getSession } from './sessions'
import { outlineJumpScript, outlineScript, recentPages, sanitizeOutline, type OutlineItem, type RecentPage } from '../shared/sidebarExtras'
import type { MediaAction } from '../shared/mediaConstants'
import { contentSnippet, isRawPageMatch, pageSearchScript, PAGE_SEARCH_MAX_RESULTS, PAGE_SEARCH_MIN_CHARS, PAGE_SEARCH_TIMEOUT_MS, type PageContentMatch } from '../shared/pageSearch'
import { isGoogleBlockedUrl } from '../shared/googleImport'
import { offerGoogleImport } from './importers/googleImportService'
import type { ShortcutDispatcher } from './shortcuts'
import { DOWNLOADS_URL, TRAIL_URL, internalPageUrl, isInternalUrl, SETTINGS_URL, type LiveTab } from './views/liveTab'
import { ViewManager } from './views/viewManager'
import { PeekHost } from './peek/peekHost'
import { extensionsApi } from './extensions/api'
import { closeExtensionPopup, extensionPopupTabId, registerPopupWindow, relayoutExtensionPopup, unregisterPopupWindow } from './extensions/popupHost'
import type { ExtensionPermissionPrompt, ExtensionsUpdate } from '../shared/extensions'
import { createPeekViewFactory } from './peek/peekView'
import { shouldPeek } from './peek/triggers'
import { availablePresets, SNOOZE_LABELS, snoozeUntil } from '../shared/snooze'
import { TAB_STRIP_PX, SPACE_RAIL_PX, edgeCursor } from '../shared/layout'
import { favoriteAway, unreadFromTitle, type Favorite, type FavoriteView } from '../shared/favorites'
import { LOCKED_CLOSE_TOAST_TEXT, undoableSpaceId } from '../shared/spaceUndo'
import { profileRegistry } from './profiles/registry'
import { buildArchiveToast } from './model'

const RENDERER_URL = process.env['ELECTRON_RENDERER_URL']

/** Symmetric ease for stepped slides (slow start and end). */
function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
}

type BoundsAnimation = { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' }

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

/** The floating Liquid Glass look (appearance.glass.frame = 'none'): macOS only, and only with the glass style. */
export function floatingFrame(s: Settings): boolean {
  return process.platform === 'darwin' && s.appearance.style === 'glass' && s.appearance.glass.frame === 'none'
}

function platformWindowOptions(s: Settings): BaseWindowConstructorOptions {
  switch (process.platform) {
    case 'darwin':
      // Liquid Glass, floating: no window material and no window shadow, a fully see-through window. What is
      // drawn (tabs, buttons, the page card) is all there is, each piece hovering over the desktop.
      if (floatingFrame(s)) {
        return {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 16, y: 20 },
          transparent: true,
          hasShadow: false,
          backgroundColor: '#00000000',
        }
      }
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
  /** This window was created see-through with no material (the floating Liquid Glass look). */
  private readonly floating: boolean
  readonly chrome: WebContentsView
  readonly overlay: WebContentsView
  readonly overlayHost: OverlayHost
  readonly views: ViewManager
  /** Permission prompts (queued per tab, shown in the overlay for the active tab). */
  readonly permissions = new WindowPermissions({
    activeWcIds: () => {
      const ids: number[] = []
      const tab = this.activeLive()?.wc.id
      if (tab !== undefined) ids.push(tab)
      const panel = this.shownPanelWcId()
      if (panel !== null) ids.push(panel)
      return ids
    },
    ownsContents: (id) =>
      this.views.liveIds().some((t) => this.views.get(t)?.wc.id === id) || (this.panels?.panelIdForWebContents(id) ?? null) !== null,
    onChange: () => this.syncPermission(),
  })
  private readonly runtime = new Map<ID, TabRuntime>()
  private readonly livePartition = new Map<ID, string>()
  /** Tabs whose next committed navigation came from typing (frecency bonus). */
  private readonly typedNav = new Set<ID>()
  private shownTabId: ID | null = null
  private broadcastQueued = false
  private readonly unsubs: (() => void)[] = []
  readonly edges: EdgeController
  readonly panels: PanelHost
  /** Media Session state from tabs and panels (metadata + playback state only). */
  readonly media = new NowPlayingHub()
  /** Built-in passwords: the account picker under sign-in fields and the "Save password?" card. */
  readonly autofill: AutofillController
  private autofillCard: { card: AutofillCard; rect: Rect } | null = null
  focusMode = false
  /** Peek: at most one floating link preview, above the overlay (which draws its scrim and control bar). */
  readonly peek: PeekHost
  private peekAttached: WebContentsView | null = null
  private peekCloseTimer: NodeJS.Timeout | null = null
  private peekSyncing = false
  /** Extension popup card (native view above the overlay) and the permission cards waiting to be shown. */
  private extPopupView: WebContentsView | null = null
  private extPrompts: ExtensionPermissionPrompt[] = []
  /** WebContents already wired for shortcuts (a Peek page adopted as a tab must not be wired twice). */
  private readonly inputWired = new WeakSet<Electron.WebContents>()
  /** LUMEN_TEST only: overrides the OS cursor for the edge controller (undefined = real cursor). */
  testCursor: { x: number; y: number } | null | undefined = undefined
  /** Test seam (LUMEN_TEST only): treat the window as focused for edge reveal (macOS won't make a test window key while the user works elsewhere). */
  testFocused: boolean | undefined = undefined

  readonly metrics = { lastOpenToPaintMs: -1, lastSnapshotMs: -1 }
  private pendingOpen: { seq: number; t0: number } | null = null

  constructor(private readonly deps: WindowDeps) {
    const core = deps.core
    const s = core.settings
    nativeTheme.themeSource = s.appearance.theme

    const b = core.session.bounds
    this.floating = floatingFrame(s)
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
        return lt && !showsCard(lt.runtime) ? lt.wc : this.chrome.webContents
      },
    )

    this.views = new ViewManager(this.win.contentView, {
      onRuntime: (id, patch) => {
        const prev = this.runtime.get(id) ?? IDLE_RUNTIME
        this.runtime.set(id, { ...prev, ...patch, live: true })
        // The page has loaded: paper mode looks at it (it does nothing unless the page is a paper).
        if (patch.loading === false && prev.loading && core.settings.tabs.paperMode && /^https?:/i.test(core.model.getTab(id)?.url ?? ''))
          void this.views.get(id)?.wc.executeJavaScriptInIsolatedWorld(PAPER_WORLD, [{ code: paperModeScript() }]).catch(() => {})
        // A scene's tab has loaded: put its scroll position back.
        if (patch.loading === false && prev.loading && this.sceneScroll.has(id)) {
          const y = this.sceneScroll.get(id)!
          this.sceneScroll.delete(id)
          void this.views.get(id)?.wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code: `window.scrollTo(0, ${Math.round(y)})` }]).catch(() => {})
        }
        // Crash state only changes view visibility; relayout (never a re-entrant sync).
        if (showsCard({ ...prev, ...patch }) !== showsCard(prev)) this.layout()
        this.broadcastState()
      },
      onMeta: (id, meta) => {
        if (!core.model.getTab(id)) return
        const patch = { ...meta }
        if (patch.title === '') delete patch.title
        core.model.updateTabMeta(id, patch)
      },
      onVisit: (id, url) => {
        if (isGoogleBlockedUrl(url)) offerGoogleImport(core, id)
        const typed = this.typedNav.delete(id)
        if (core.isPrivateTab(id)) return // private Spaces never write history
        core.recordVisit(url, core.model.getTab(id)?.title ?? '', typed)
        core.recordTrail(id, url)
      },
      zenBlocks: (url) => core.zenBlocks(url),
      onZenPull: (url) => core.zenPull(url),
      onTitle: (id, url, title) => {
        if (core.isPrivateTab(id)) return
        core.updateHistoryTitle(url, title)
        core.titleTrail(id, url, title)
      },
      onOpenWindow: (openerId, url, disposition) => {
        const opener = core.model.getTab(openerId)
        const activate = disposition !== 'background-tab'
        // SigmaOS-style: a page opened from another page (click, ⌘-click, window.open) is its subpage, right below it
        // and so in its folder. One level deep: from a subpage it lands just after it under the same parent.
        if (core.settings.sidebar.subpagesOnCmdClick && opener) {
          const child = this.openAsSubpage(opener, url, activate)
          if (child) return
        }
        core.model.createTab({ spaceId: opener?.spaceId, url, activate })
      },
      // ⇧+click a link → open it beside the current page.
      onOpenInSplit: (openerId, url) => {
        const opener = core.model.getTab(openerId)
        if (!opener) return
        const tab = core.model.createTab({ spaceId: opener.spaceId, url, activate: false })
        this.openSplit(opener.id, tab.id, 'right')
      },
      attachInput: (wc) => this.wireInput(wc),
      network: () => core.settings.network,
      onPeekIntent: (openerId, intent) => {
        const opener = core.model.getTab(openerId)
        if (!opener || !core.model.getSpace(opener.spaceId)) return false
        const hit = shouldPeek({
          ...intent,
          openerUrl: opener.url,
          openerLocked: opener.pinned,
          settings: core.settings.peek,
        })
        if (!hit) return false
        return this.openPeek(intent.url, openerId)
      },
    })

    this.peek = new PeekHost(
      createPeekViewFactory((wc) => {
        this.wireInput(wc)
        // Esc inside the Peek page closes Peek (only while it is still a Peek, not after adoption).
        wc.on('before-input-event', (e, input) => {
          if (input.type === 'keyDown' && input.key === 'Escape' && this.peek.webContents() === wc) {
            e.preventDefault()
            this.closePeek()
          }
        })
      }),
      { onChange: () => this.syncPeek(), onExpand: (e) => this.adoptPeek(e) },
      { radius: core.settings.appearance.radius + 4 },
    )

    // ── right panel: web panels (Music by default), shared partition, never discarded ──
    const factories = createElectronPanelFactories({
      onView: (view) => {
        this.trackPointer(view.webContents, () => view.getBounds())
        // Esc in an expanded panel steps it down a size (Full → Wide → Mini).
        view.webContents.on('before-input-event', (e, input) => {
          if (input.type !== 'keyDown' || input.key !== 'Escape' || !this.edges.view(this.panelSide).visible) return
          const size = this.panelShownSize()
          if (size === 'mini') return
          e.preventDefault()
          this.panels.setSize(smallerPanelSize(size))
        })
      },
      trace: (e) => this.edgeTrace?.(e),
      partition: () => this.core.profiles.panelsPartition(), // Personal's session
      mediaPreload: join(__dirname, '../preload/media.js'),
      framePreload: join(__dirname, '../preload/index.js'),
      loadFrame: (wc) => {
        deps.shortcuts.attach(wc)
        recoverOnCrash(wc, 'panel-frame')
        if (RENDERER_URL) void wc.loadURL(`${RENDERER_URL}/panel.html`)
        else void wc.loadFile(join(__dirname, '../renderer/panel.html'))
      },
      getWindow: () => this.win as unknown as Electron.BrowserWindow,
    })
    this.panels = new PanelHost({
      zenBlocks: (url) => core.zenBlocksPanel(url),
      onZenRest: (def) => core.pushToast({ id: 'zen-panel', kind: 'info', text: `${def.title} is resting while Zen is on`, archivedIds: [] }),
      store: {
        load: () => (core.db.kv.getRaw('panels') as PanelDef[] | null) ?? null,
        save: (defs) => core.db.kv.setRaw('panels', defs),
      },
      createView: (def, cb) => {
        const h = factories.createView(def, cb)
        // Shortcuts (⌘S, ⌥⌘S, ⌘T…) must work while a panel page has focus.
        const wc = (h.view as WebContentsView).webContents
        if (wc) {
          deps.shortcuts.attach(wc, { page: true })
        }
        return h
      },
      createFrame: () => factories.createFrame(),
      getSettings: () => core.settings.panels,
      setMusicServices: (musicServices) => core.setSettings({ panels: { musicServices } }),
      onChange: () => {
        this.broadcastState()
        this.verifyPanelShown() // a newly picked site must really be on screen too
        this.syncPermission() // the picked site's waiting prompt (or the tab's again)
      },
      // The strip's form or right-click menu is open: a floating panel stays until it closes.
      onHold: (reason, on) => this.edges.hold(this.panelSide, `panel-${reason}`, on),
      // A site opened beside the rail (or closed back to it): the frame and, when docked, the page card resize.
      onOpenChange: () => this.layout(),
      side: () => this.panelSide,
      trace: (e) => this.edgeTrace?.(e),
      onResize: (width) => {
        const { width: W } = this.win.getContentBounds()
        // Dragging resizes whatever size is showing: Wide changes the Wide share of the window, Mini its width.
        if (this.edges.view(this.panelSide).visible && this.panelShownSize() === 'wide') {
          const frac = Math.min(0.8, Math.max(0.3, width / Math.max(1, W)))
          core.setSettings({ rightPanel: { wideFraction: Math.round(frac * 1000) / 1000 } })
          return
        }
        const max = Math.round(W * core.settings.rightPanel.maxFraction)
        this.edges.setWidth(this.panelSide, Math.min(width, max))
        core.setSettings({ rightPanel: { width: this.edges.view(this.panelSide).width } })
      },
      shownSize: () => this.panelShownSize(),
      onSizeChange: () => {
        this.panelDismissed = false
        this.layout()
        this.broadcastState()
      },
      onOpenAsTab: (url) => {
        core.model.createTab({ url })
      },
      onSitePermissions: (id) => {
        const wcId = this.panels.webContentsIdOf(id)
        const wc = wcId === null ? undefined : webContents.fromId(wcId)
        if (wc && !wc.isDestroyed()) askSiteMedia(wc)
      },
      // Read Later (built-in panel): open a saved page in a new tab in the current Space (it stays in the list until
      // you remove it).
      // History tool: recent pages, or a search; a pick opens in a new tab in the current Space.
      getHistory: (query) =>
        (query.trim() ? core.db.history.search(query, HISTORY_PANEL_MAX) : core.db.history.recent(HISTORY_PANEL_MAX)).map((h) => ({ url: h.url, title: h.title, lastVisitAt: h.lastVisitAt })),
      onHistoryOpen: (url) => {
        if (/^https?:/i.test(url)) core.model.createTab({ url })
      },
      getReadLater: () => core.readLater,
      onReadLaterOpen: (id) => {
        const item = core.readLater.find((x) => x.id === id)
        if (item) core.model.createTab({ url: item.url })
      },
      onReadLaterRemove: (id) => core.removeReadLater(id),
      onRemoved: (def) =>
        core.pushToast({ id: `panel-removed-${def.id}`, kind: 'panelRemoved', text: `Removed “${def.title}” from the panel`, archivedIds: [], panelId: def.id }),
      getNotes: () => this.notesState(),
      onNoteSave: (key, text) => {
        const page = this.notePages.get(key)
        if (page && !page.private) core.saveNote(page, text)
      },
      onNoteOpen: (key) => {
        const n = core.note(key)
        if (n) core.model.createTab({ url: n.url })
      },
      onNoteDelete: (key) => core.deleteNote(key),
      onNotesView: (view) => {
        this.leaveMyNote()
        this.notesView = view
        this.panels.notesChanged()
      },
      onMyNoteNew: () => this.newMyNote(),
      onMyNoteOpen: (id) => {
        this.leaveMyNote()
        this.openMyNote = id && core.myNote(id) ? id : null
        this.panels.notesChanged()
      },
      onMyNoteSave: (id, text) => void core.saveMyNote(id, text),
      onMyNoteDelete: (id) => {
        if (this.openMyNote === id) this.openMyNote = null
        core.deleteMyNote(id)
      },
      onMyNotesQuery: (query) => {
        this.myNotesQuery = query
        this.panels.notesChanged()
      },
      claudePanel: { url: (process.env.LUMEN_TEST && process.env.LUMEN_TEST_CLAUDE_URL) || CLAUDE_URL },
      onClaudeSendPage: () => void this.sendPageToClaude(),
      onReveal: (source) => {
        if (source.kind === 'tab') core.model.activateTab(source.id)
        else if (!this.edges.view(this.panelSide).visible) this.edges.toggle(this.panelSide)
      },
      onControlTab: (tabId, action) => {
        const lt = this.views.get(tabId)
        if (lt) controlMedia(webContentsTarget(lt.wc), action, process.platform)
      },
      // The Now Playing pill is for what plays in the right panel only (music, panels); tabs have their own controls.
      getNowPlaying: () => this.media.current('panel'),
    })
    this.panels.attach(this.win.contentView)
    this.unsubs.push(
      this.media.subscribe(() => {
        this.panels.setNowPlaying(this.media.current('panel'))
        this.layout()
        this.broadcastState()
      }),
    )

    deps.shortcuts.attach(this.chrome.webContents)
    deps.shortcuts.attach(this.overlay.webContents)
    // ⌘Z undoes a Space delete, but only for keys typed in Lumen's own UI (never in web pages).
    this.wireUndoKey(this.chrome.webContents)
    this.wireUndoKey(this.overlay.webContents)
    this.trackPointer(this.chrome.webContents, () => this.chrome.getBounds())
    this.trackPointer(this.overlay.webContents, () => this.overlay.getBounds())

    recoverOnCrash(this.chrome.webContents, 'chrome')
    recoverOnCrash(this.overlay.webContents, 'overlay')
    rendererEntry(this.chrome, 'chrome')
    rendererEntry(this.overlay, 'overlay')
    // Anything shown before the overlay page finished loading (e.g. the launch archive toast) would be lost.
    this.overlay.webContents.on('did-finish-load', () => {
      if (this.overlayHost.kind === 'toast') {
        this.overlayHost.close({ refocus: false })
        this.syncToast()
      } else if (this.overlayHost.kind === 'permission') {
        // Re-show the pending prompt; closeOverlay() here would Block a request the user never saw.
        this.overlayHost.close({ refocus: false })
        this.syncPermission()
      } else if (this.overlayHost.kind === 'extensionPermission') {
        this.overlayHost.close({ refocus: false })
        this.syncExtensionPermission()
      } else if (this.overlayHost.kind === 'sidebar') {
        // The overlay page (re)loaded while the floating sidebar was revealed (first launch, crash recovery): show it
        // again instead of leaving the edge "revealed" with nothing drawn.
        this.overlayHost.close({ refocus: false })
        if (this.edges.view(this.tabsSide).visible && this.edges.view(this.tabsSide).floating) this.openOverlay('sidebar')
      } else if (this.overlayHost.kind === 'find') {
        // ⌘F pressed before the overlay page finished loading (just after launch, or a crash reload): show the bar
        // again (it closed the bar before, so ⌘F seemed to do nothing).
        this.overlayHost.close({ refocus: false })
        this.openFind()
      } else if (this.overlayHost.isOpen) this.closeOverlay()
    })

    const saveBounds = () => {
      if (!this.win.isMinimized() && !this.win.isFullScreen()) core.updateSession({ bounds: this.win.getBounds() })
    }
    this.win.on('resize', () => {
      this.layout()
      relayoutExtensionPopup(this.win.id)
      saveBounds()
    })
    this.win.on('moved', saveBounds)
    this.win.on('focus', () => {
      this.edgeTrace?.({ ev: 'focus' })
      this.broadcastState()
    })
    // macOS "swipe between pages" (two/three-finger, the system trackpad setting): left = Back, right = Forward.
    this.win.on('swipe', (_e, direction) => {
      if (direction === 'left') this.run('nav.back')
      else if (direction === 'right') this.run('nav.forward')
    })
    this.win.on('blur', () => {
      this.edgeTrace?.({ ev: 'blur' })
      closeExtensionPopup(this.win.id) // popups are transient: leaving the window dismisses them
      this.broadcastState()
    })

    this.unsubs.push(core.onChange(() => this.sync()))
    this.unsubs.push(core.onZen(() => this.applyZen()))
    this.unsubs.push(core.onReadLater(() => this.panels.readLaterChanged()))
    this.unsubs.push(core.onNotes(() => this.panels.notesChanged()))
    this.unsubs.push(
      core.onSettings((next, prev) => {
        if (next.appearance.theme !== prev.appearance.theme) nativeTheme.themeSource = next.appearance.theme
        // Window material was only read when the window was created: re-apply it live.
        if (process.platform === 'darwin' && !this.floating && next.appearance.glass.macVibrancy !== prev.appearance.glass.macVibrancy) this.win.setVibrancy(next.appearance.glass.macVibrancy)
        if (process.platform === 'win32' && next.appearance.glass.winMaterial !== prev.appearance.glass.winMaterial) this.win.setBackgroundMaterial(next.appearance.glass.winMaterial)
        if (JSON.stringify(next.panels) !== JSON.stringify(prev.panels)) this.panels.syncSettings()
        if (JSON.stringify(next.zen) !== JSON.stringify(prev.zen)) this.applyZen()
        // The edge machines are seeded from the saved window session; a Settings change must still win, live.
        if (next.sidebar.side !== prev.sidebar.side) {
          // Swap the two edges' states so the tab sidebar keeps its mode/width on its new edge.
          const a = this.edges.view(prev.sidebar.side)
          const b = this.edges.view(next.sidebar.side)
          this.edges.setMode(next.sidebar.side, a.mode)
          this.edges.setWidth(next.sidebar.side, a.width)
          this.edges.setMode(prev.sidebar.side, b.mode)
          this.edges.setWidth(prev.sidebar.side, b.width)
          this.panels.syncSettings()
        }
        if (next.sidebar.mode !== prev.sidebar.mode) this.edges.setMode(this.tabsSide, next.sidebar.mode)
        if (next.sidebar.width !== prev.sidebar.width) this.edges.setWidth(this.tabsSide, next.sidebar.width)
        // The right panel's mode/width live in the edge controller (seeded from the saved session): push Settings changes in.
        if (next.rightPanel.mode !== prev.rightPanel.mode) this.edges.setMode(this.panelSide, next.rightPanel.mode)
        if (next.rightPanel.width !== prev.rightPanel.width) this.edges.setWidth(this.panelSide, next.rightPanel.width)
        this.layout()
        this.broadcastState()
      }),
    )

    // ── edge reveal (auto-hide / pinned) for both window edges ──
    const session = core.session
    this.edges = new EdgeController({
      trace: this.edgeTrace ?? undefined,
      env: {
        now: () => Date.now(),
        cursor: () => {
          if (this.win.isDestroyed()) return null
          // Test seam (LUMEN_TEST only): e2e tests can't move the OS cursor.
          if (this.testCursor !== undefined) return this.testCursor
          // Under LUMEN_TEST the owner's real mouse (resting wherever while the suite runs) is ignored, so it can't
          // prime or reveal an edge mid-test. Specs that drive real pointer input opt in with LUMEN_TEST_REAL_CURSOR.
          if (process.env.LUMEN_TEST && !process.env.LUMEN_TEST_REAL_CURSOR) return null
          const p = screen.getCursorScreenPoint()
          const b = this.win.getContentBounds()
          // Just past the window's left/right edge (the window doesn't touch the screen edge, so a flick overshoots
          // it, or the cursor rests against the screen edge in a narrow gap): still "at the edge" of the window.
          const d = screen.getDisplayMatching(b).bounds
          return edgeCursor(p.x - b.x, p.y - b.y, b.width, b.height, b.x - d.x, d.x + d.width - (b.x + b.width))
        },
        contentSize: () => {
          const b = this.win.getContentBounds()
          return { width: b.width, height: b.height }
        },
        windowFocused: () => !this.win.isDestroyed() && (this.testFocused ?? this.win.isFocused()),
      },
      // Everything the floating card covers counts as "over the sidebar": the Space rail between the edge and the
      // tab column, plus the card's inset on both sides (otherwise its outer strip, where the row hover actions
      // and the resize handle live, reads as "left" and the sidebar hides under the pointer).
      // The right panel showing only its icon rail is that narrow: its "inside" ends at the rail, not at the
      // remembered panel width (a negative lead shortens the column).
      lead: (side) =>
        (side === this.tabsSide ? SPACE_RAIL_PX : this.panels && !this.panels.isOpen ? PANEL_RAIL_WIDTH - (this.edges?.view(side).width ?? PANEL_RAIL_WIDTH) : 0) +
        2 * core.settings.appearance.pageInset,
      // The trigger zone covers the whole gutter (window edge → page card), never less than hotZonePx.
      timing: () => {
        const e = core.settings.edges
        const inset = core.settings.appearance.pageInset
        return { ...e, hotZonePx: Math.max(e.hotZonePx, inset + (inset > 0 ? 1 : 0)) }
      },
      initial: {
        [this.tabsSide]: session.edges?.[this.tabsSide] ?? { mode: core.settings.sidebar.mode, width: session.sidebar.width },
        [this.panelSide]: session.edges?.[this.panelSide] ?? { mode: core.settings.rightPanel.mode, width: core.settings.rightPanel.width },
      },
    })
    this.unsubs.push(this.edges.onChange(() => this.onEdgesChanged()))
    this.autofill = new AutofillController({
      store: core.passwords,
      settings: () => core.settings.passwords,
      activeTabId: () => core.model.activeTabId,
      isPrivateTab: (id) => core.isPrivateTab(id),
      tabUrl: (id) => {
        const lt = this.views.get(id)
        return lt && !lt.wc.isDestroyed() ? lt.wc.getURL() : null
      },
      tabGeometry: (id) => {
        const lt = this.views.get(id)
        return lt && !lt.wc.isDestroyed() ? { bounds: lt.view.getBounds(), zoom: lt.wc.getZoomFactor() } : null
      },
      contentRect: () => this.contentRect,
      show: (card, rect) => this.showAutofillCard(card, rect),
      hide: () => this.hideAutofillCard(),
      fill: (id, msg) => {
        const lt = this.views.get(id)
        if (!lt || lt.wc.isDestroyed()) return
        lt.wc.focus()
        lt.wc.send(PW_FILL_CHANNEL, msg)
      },
      toast: (text) => this.core.pushToast({ id: 'passwords', kind: 'info', text, archivedIds: [] }),
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (t) => clearTimeout(t as NodeJS.Timeout),
    })
    this.overlay.webContents.on('focus', () => {
      if (this.overlayHost.kind === 'autofill') this.autofill.cardFocused()
    })
    this.unsubs.push(this.edges.onPrime((side, on) => this.onEdgePrimed(side, on)))
    this.unsubs.push(
      this.edges.onPersist((side) => {
        // ⌘S / ⌥⌘S / drag-resize: Settings shows the same mode and width (one source of truth for the UI).
        const v = this.edges.view(side)
        if (side === this.tabsSide) {
          const s = core.settings.sidebar
          if (s.mode !== v.mode || s.width !== v.width) core.setSettings({ sidebar: { mode: v.mode, width: v.width } })
        } else if (core.settings.rightPanel.mode !== v.mode || core.settings.rightPanel.width !== v.width) {
          core.setSettings({ rightPanel: { mode: v.mode, width: v.width } })
        }
        core.updateSession({
          edges: {
            left: { mode: this.edges.view('left').mode, width: this.edges.view('left').width },
            right: { mode: this.edges.view('right').mode, width: this.edges.view('right').width },
          },
        })
      }),
    )
    this.edges.start()

    registerPopupWindow(this.win.id, {
      contentSize: () => {
        const { width, height } = this.win.getContentBounds()
        return { width, height }
      },
      radius: () => core.settings.appearance.radius + 4,
      mount: (v) => {
        this.openOverlay('extensionPopup')
        this.extPopupView = v
        this.win.contentView.addChildView(v)
      },
      unmount: (v) => {
        if (this.extPopupView === v) this.extPopupView = null
        if (this.win.isDestroyed()) return
        try {
          this.win.contentView.removeChildView(v)
        } catch {
          // already detached
        }
        if (this.overlayHost.kind === 'extensionPopup') this.finishClose()
      },
      sendFrame: (rect) => this.send(this.overlay, 'extensions:popupFrame', rect),
      activeTabId: () => this.core.model.activeTabId,
      wireInput: (wc) => this.wireInput(wc),
      pushUpdate: (u) => this.pushExtensionsUpdate(u),
      queuePermission: (p) => {
        this.extPrompts.push(p)
        this.syncExtensionPermission()
      },
      dismissPermission: (id) => this.dismissExtensionPermission(id),
    })
    const winId = this.win.id
    this.win.on('closed', () => {
      if (this.clipTimer) clearInterval(this.clipTimer)
      unregisterPopupWindow(winId)
      for (const p of this.extPrompts) this.denyExtensionPrompt(p.requestId)
      this.extPrompts = []
    this.cancelPanelStep()
    if (this.panelHideTimer) clearInterval(this.panelHideTimer)
    this.panelHideTimer = null
      this.edges.dispose()
      for (const u of this.unsubs) u()
      if (this.peekCloseTimer) clearTimeout(this.peekCloseTimer)
      this.peek.finishClose()
      this.permissions.denyAll()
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
    this.startClippings()
  }

  private get core(): AppCore {
    return this.deps.core
  }

  /** Physical edge of the tab sidebar (settings.sidebar.side); the right panel takes the other edge. */
  get tabsSide(): EdgeSide {
    return this.deps.core.settings.sidebar.side
  }
  get panelSide(): EdgeSide {
    return this.tabsSide === 'left' ? 'right' : 'left'
  }

  /** Docked = visible and reserving space (pinned, not floating). */
  private docked(side: EdgeSide): boolean {
    const v = this.edges.view(side)
    return v.visible && !v.floating
  }

  /** Back-compat view of the tab sidebar for older call sites/tests. */
  get sidebar(): { width: number; collapsed: boolean } {
    const v = this.edges.view(this.tabsSide)
    return { width: v.width, collapsed: !this.docked(this.tabsSide) }
  }

  /** Overlay shown off-screen (warm) while the cursor is near the tab sidebar's hidden edge. */
  private overlayPrimed = false
  /** Panel views shown off-screen (warm) while the cursor is near the panel's hidden edge. */
  private panelPrimed = false

  /** Same size as the floating sidebar, parked just outside the window: painting, but covering nothing. */
  private primedOverlayRect(): Rect {
    const f = this.floatingSidebarRect()
    const { width } = this.win.getContentBounds()
    return { ...f, x: this.tabsSide === 'left' ? -f.width - 64 : width + 64 }
  }

  /**
   * Pre-warm a hidden edge: a hidden WebContentsView needs a frame or two before it paints again,
   * so near the edge we make the views visible off-screen. The reveal then only moves them.
   */
  private onEdgePrimed(side: EdgeSide, on: boolean): void {
    if (side === this.tabsSide) {
      if (on && this.overlayHost.kind === null && !this.exiting) {
        this.overlayPrimed = true
        this.overlay.setBounds(this.primedOverlayRect())
        this.overlay.setVisible(true)
        void this.primeSnapshot()
      } else if (!on && this.overlayPrimed) {
        this.overlayPrimed = false
        if (this.overlayHost.kind === null) {
          this.overlay.setVisible(false)
          this.layout()
        }
      }
    }
    if (side === this.panelSide && on !== this.panelPrimed) {
      this.panelPrimed = on
      if (!this.edges.view(this.panelSide).visible) this.layoutPanel()
    }
  }

  /** Edge state changed: re-layout, float/unfloat the tab sidebar in the overlay layer. */
  private onEdgesChanged(): void {
    const tabs = this.edges.view(this.tabsSide)
    const k = this.overlayHost.kind
    this.edgeTrace?.({ ev: 'edges', tabs, overlay: k, exiting: this.exiting?.seq ?? null })
    if (tabs.visible && tabs.floating && this.htmlFullscreenTab) {
      // Fullscreen video: the sidebar doesn't open over it (the edge is the screen edge now).
    } else if (tabs.visible && tabs.floating) {
      if (k === 'sidebar' && this.exiting) this.cancelOverlayExit()
      else if (k === 'sidebar') {
        // Already on screen (a re-reveal before the hide reached the overlay): nothing to open.
      }
      // A passing popover (link preview, site info, extensions menu, drop zones) gives way to the sidebar; the
      // palette / address bar (you're typing) and permission prompts (answer first) keep it.
      else if (k === null || k === 'toast' || k === 'peek' || k === 'siteinfo' || k === 'extensions' || k === 'pageTools' || k === 'dropzones' || k === 'autofill' || k === 'find') {
        this.revealingSidebar = true
        try {
          if (k !== null && k !== 'toast') this.closeOverlay({ animate: false })
          this.openOverlay('sidebar')
        } finally {
          this.revealingSidebar = false
        }
      } else this.edgeTrace?.({ ev: 'blocked', overlay: k })
      this.verifySidebarShown()
    } else if (k === 'sidebar' && !this.exiting) {
      // floating → pinned: the docked sidebar takes over in place, so no exit animation.
      this.closeOverlay({ animate: !(tabs.visible && !tabs.floating) })
    }
    this.layout()
    this.syncPermission() // the right panel came or went: its page's prompt shows only while it is on screen
    // A floating reveal/hide changes nothing the renderers lay out: tell them after the slide, so no
    // snapshot (and no React render) lands while it animates. Docking still updates at once.
    const floatOnly = (tabs.floating || k === 'sidebar') && !this.docked(this.tabsSide)
    if (this.edgeBroadcastTimer) clearTimeout(this.edgeBroadcastTimer)
    this.edgeBroadcastTimer = null
    if (!floatOnly) return this.broadcastState()
    this.edgeBroadcastTimer = setTimeout(() => {
      this.edgeBroadcastTimer = null
      if (!this.win.isDestroyed()) this.broadcastState()
    }, Math.max(openMs(this.core.settings), closeMs(this.core.settings)) + 40)
  }
  private edgeBroadcastTimer: NodeJS.Timeout | null = null
  /** onEdgesChanged is swapping a passing popover for the sidebar: the brief overlay gap is not a dismissal. */
  private revealingSidebar = false
  /** Last value given to setWindowButtonVisibility (BaseWindow has no getter; tests read it). */
  windowButtonsShown = false

  /**
   * The floating sidebar is not on screen but the edge machine still says it is (another overlay replaced it, or it
   * was closed directly). Without this the window buttons stayed up and the next trip to the edge did nothing.
   */
  private releaseFloatingSidebar(reason: string): void {
    if (this.revealingSidebar) return
    const tabs = this.edges.view(this.tabsSide)
    if (tabs.visible && tabs.floating) this.edges.dismiss(this.tabsSide, reason)
  }

  /**
   * Shortly after a reveal, check the floating sidebar really is on screen (overlay view visible, card open). If the
   * renderer missed the show (it was busy or reloading), show it again. Logged to the edge trace when enabled.
   */
  private verifySidebarShown(): void {
    if (this.verifyTimer) clearTimeout(this.verifyTimer)
    this.verifyTimer = setTimeout(async () => {
      this.verifyTimer = null
      const tabs = this.edges.view(this.tabsSide)
      if (this.win.isDestroyed() || !tabs.visible || !tabs.floating || this.overlayHost.kind !== 'sidebar' || this.exiting) return
      const t0 = Date.now()
      let open: boolean | null = null
      try {
        open = await Promise.race([
          this.overlay.webContents.executeJavaScript(`!!document.querySelector('.sidebar-float.is-open')`) as Promise<boolean>,
          new Promise<null>((r) => setTimeout(() => r(null), 1000)),
        ])
      } catch {
        open = null
      }
      const viewVisible = this.overlay.getVisible()
      this.edgeTrace?.({ ev: 'verify', open, viewVisible, answerMs: Date.now() - t0, bounds: this.overlay.getBounds() })
      const still = this.edges.view(this.tabsSide)
      if ((open === false || !viewVisible) && still.visible && still.floating && this.overlayHost.kind === 'sidebar' && !this.exiting) {
        this.edgeTrace?.({ ev: 'heal' })
        this.overlay.setVisible(true)
        this.openOverlay('sidebar')
      }
    }, 300)
  }
  private verifyTimer: NodeJS.Timeout | null = null

  /** Right-click on a web page: Chrome's menu (links, images, selection, spelling, editing, page actions). */
  private async pageContextMenu(wc: Electron.WebContents, params: Electron.ContextMenuParams): Promise<void> {
    const p = params as unknown as PageMenuParams
    const engine = this.core.settings.search.engine
    const ENGINE_NAMES: Record<string, string> = { google: 'Google', duckduckgo: 'DuckDuckGo', kagi: 'Kagi', bing: 'Bing', brave: 'Brave', custom: 'the Web' }
    const h = wc.navigationHistory
    const items = buildPageMenu(p, { canGoBack: h.canGoBack(), canGoForward: h.canGoForward(), engineName: ENGINE_NAMES[engine] ?? 'the Web', platform: process.platform })
    const path = await this.popupMenu(items.map((it) => (it.separator ? { label: '', separator: true } : { label: it.label, disabled: it.disabled })))
    const picked = path ? items[path[0]!] : undefined
    if (picked?.action && !wc.isDestroyed()) this.runPageMenu(wc, picked.action, p)
  }

  private runPageMenu(wc: Electron.WebContents, a: PageMenuAction, p: PageMenuParams): void {
    const m = this.core.model
    const openerId = this.views.liveIds().find((x) => this.views.get(x)?.wc === wc)
    const opener = openerId ? m.getTab(openerId) : undefined
    switch (a.kind) {
      case 'openTab':
        if (this.core.settings.sidebar.subpagesOnCmdClick && opener && this.openAsSubpage(opener, a.url, false)) return
        m.createTab({ spaceId: opener?.spaceId, url: a.url, activate: false })
        return
      case 'openSplit': {
        if (!opener) return void m.createTab({ url: a.url })
        const tab = m.createTab({ spaceId: opener.spaceId, url: a.url, activate: false })
        return this.openSplit(opener.id, tab.id, 'right')
      }
      case 'openIncognito': {
        const space =
          m.spaces.find((s) => s.private && s.kind !== 'inbox' && s.kind !== 'quick') ??
          m.createSpace({ name: 'Incognito', color: SPACE_PALETTE[SPACE_PALETTE.length - 1]!, icon: 'lock', private: true })
        m.createTab({ spaceId: space.id, url: a.url })
        return
      }
      case 'copyText':
        return void clipboard.writeText(a.text)
      case 'download':
        return wc.downloadURL(a.url)
      case 'copyImage':
        return wc.copyImageAt(p.x, p.y)
      case 'search':
        m.createTab({ spaceId: opener?.spaceId, url: resolveInput(a.text, searchTemplate(this.core.settings)).url })
        return
      case 'lookUp':
        return wc.showDefinitionForSelection()
      case 'replaceMisspelling':
        return wc.replaceMisspelling(a.word)
      case 'addToDictionary':
        wc.session.addWordToSpellCheckerDictionary(a.word)
        return
      case 'edit':
        return void wc[a.op]()
      case 'back':
        return wc.navigationHistory.goBack()
      case 'forward':
        return wc.navigationHistory.goForward()
      case 'reload':
        return wc.reload()
      case 'savePage':
        return void this.savePageAs(wc)
      case 'print':
        return wc.print()
      case 'viewSource':
        return this.viewSource(wc)
      case 'askClaude':
        return void this.sendPageToClaude()
      case 'inspect':
        return wc.inspectElement(p.x, p.y)
    }
  }

  /** Save Page As…: the page with its images and styles (Web Page, Complete), to a place you choose. */
  async savePageAs(wc: Electron.WebContents): Promise<void> {
    const title = (wc.getTitle() || 'Page').replace(/[/\\:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'Page'
    const r = await dialog.showSaveDialog({ defaultPath: join(app.getPath('downloads'), `${title}.html`), filters: [{ name: 'Web Page, Complete', extensions: ['html'] }] })
    if (r.canceled || !r.filePath || wc.isDestroyed()) return
    try {
      await wc.savePage(r.filePath, 'HTMLComplete')
    } catch {
      this.core.pushToast({ id: 'save-page', kind: 'info', text: 'Could not save this page', archivedIds: [] })
    }
  }

  /** View Page Source: the page's HTML in a new tab, beside it. */
  viewSource(wc: Electron.WebContents): void {
    const url = wc.getURL()
    if (!/^(https?|file|data):/i.test(url)) return
    const openerId = this.views.liveIds().find((x) => this.views.get(x)?.wc === wc)
    const opener = openerId ? this.core.model.getTab(openerId) : undefined
    this.core.model.createTab({ spaceId: opener?.spaceId, url: `view-source:${url}` })
  }

  /** The removal toast's Undo: the site goes back into the right panel where it was. */
  restorePanel(id: ID): void {
    this.panels.restore(id)
  }

  /** Run a model op that may legitimately refuse (e.g. indent with nothing above); never crash IPC. */
  tryModel(fn: () => unknown): void {
    try {
      fn()
    } catch (e) {
      if (!(e instanceof ModelError)) throw e
    }
  }

  // ── Sigma-style sidebar: folders, Quick Search, Space undo, intents ───────

  /** Delete a folder. `closeTabs` archives its tabs (and their subpages, restorable from the toast); otherwise they stay, in its place. */
  deleteFolder(folderId: ID, closeTabs: boolean): void {
    const m = this.core.model
    if (closeTabs) {
      const ids = m.folderTabIds(folderId)
      for (const id of ids) this.closeSplit(id)
      const archived = this.core.archiveNow(ids)
      const toast = buildArchiveToast(archived)
      if (toast) this.core.pushToast(toast)
    }
    m.deleteFolder(folderId)
  }

  /** ⌥⌘K / space:toggleQuick: enter Quick Search and open ⌘T in it, or leave it (back to the previous Space). */
  toggleQuickSearch(): void {
    const r = this.core.model.toggleQuick()
    const k = this.overlayHost.kind
    if (k !== null && k !== 'toast') this.closeOverlay({ animate: false })
    if (r.entered) this.openOverlay('palette', 'newTab')
  }

  /**
   * ⌘⇧N: switch to the Incognito Space (the first private Space; one named "Incognito" is created on first use)
   * and open the new-tab palette there. Private Spaces use in-memory sessions and never survive a restart.
   */
  openIncognito(): void {
    const m = this.core.model
    const space =
      m.spaces.find((s) => s.private && s.kind !== 'inbox' && s.kind !== 'quick') ??
      m.createSpace({ name: 'Incognito', color: SPACE_PALETTE[SPACE_PALETTE.length - 1]!, icon: 'lock', private: true })
    const k = this.overlayHost.kind
    if (k !== null && k !== 'toast') this.closeOverlay({ animate: false })
    m.activateSpace(space.id)
    this.openOverlay('palette', 'newTab')
  }

  /** The chrome (or floating sidebar) renderer opens one of its editors; the sidebar is revealed if it is hidden. */
  sendSidebarIntent(intent: EventMap['sidebar:intent'], opts: { needsColumn: boolean }): void {
    const tabs = this.edges.view(this.tabsSide)
    if (tabs.visible && !tabs.floating) return this.send(this.chrome, 'sidebar:intent', intent)
    if (!opts.needsColumn && this.railKept) return this.send(this.chrome, 'sidebar:intent', intent)
    if (!tabs.visible) this.edges.toggle(this.tabsSide) // keyboard peek: the floating sidebar opens (synchronously) before the intent is sent
    this.send(this.overlayHost.kind === 'sidebar' ? this.overlay : this.chrome, 'sidebar:intent', intent)
  }

  /** extensions.passwordManager: the chosen extension's popup for the active tab, else Settings → Extensions. */
  async openPasswordManager(): Promise<{ ok: boolean; error?: string }> {
    const fail = (text: string, settings: boolean) => {
      if (settings) this.openSettings('extensions')
      this.core.pushToast({ id: 'password-manager', kind: 'info', text, archivedIds: [] })
      return { ok: false, error: text }
    }
    const id = this.core.settings.extensions.passwordManagerId
    if (!id) {
      // No extension chosen: Lumen's own passwords.
      this.openSettings('passwords')
      return { ok: true }
    }
    const space = this.core.model.getSpace(this.core.model.activeSpaceId ?? '')
    const profileId = (space && !space.private && profileRegistry().byPartition(space.partition)?.id) || 'personal'
    let info
    try {
      info = extensionsApi().list(profileId).find((e) => e.id === id)
    } catch {
      return fail('Extensions are not available right now', false)
    }
    if (!info || !info.enabled || info.blockedReason) return fail('That password manager is not installed or is turned off. Choose one in Settings → Extensions', true)
    const lt = this.activeLive()
    if (!lt || lt.internal || lt.wc.isDestroyed()) return fail('Open a web page first: password managers work on websites', false)
    const c = this.contentRect
    await extensionsApi().activate(this.win.id, id, { x: c.x + c.width - 8, y: c.y, width: 1, height: 1 })
    return { ok: true }
  }

  private wireUndoKey(wc: Electron.WebContents): void {
    wc.on('before-input-event', (_e, input) => {
      if (input.type !== 'keyDown' || input.isAutoRepeat || input.alt || input.shift || input.key.toLowerCase() !== 'z') return
      if (!(process.platform === 'darwin' ? input.meta : input.control)) return
      void this.undoFromUi(wc)
    })
  }

  /**
   * ⌘Z typed in Lumen's own UI (chrome or overlay): restore the Space whose "deleted" toast is showing.
   * Does nothing when no such toast shows, or when a text field has focus (it keeps its own undo).
   */
  async undoFromUi(wc: Electron.WebContents): Promise<boolean> {
    if (!undoableSpaceId(this.core.toasts) || wc.isDestroyed()) return false
    const editing = await wc
      .executeJavaScript(`(() => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) })()`)
      .catch(() => true)
    if (editing) return false
    return this.core.undoLastSpaceDelete()
  }

  /** The Space rail stays on screen beside the page card (auto-hide mode, keepRailVisible, not in focus mode). */
  private get railKept(): boolean {
    return this.core.settings.sidebar.keepRailVisible && this.edges.view(this.tabsSide).mode === 'auto' && !this.focusMode
  }

  /** Done (archive, restorable) or Close (discard). Locked tabs refuse with "Locked · Unlock". */
  closeTab(tabId: ID, how: 'done' | 'close'): void {
    const m = this.core.model
    const tab = m.getTab(tabId)
    if (!tab) return
    if (tab.pinned) {
      this.core.pushToast({ id: `locked-${tabId}`, kind: 'locked', text: LOCKED_CLOSE_TOAST_TEXT, archivedIds: [], tabId })
      return
    }
    this.closeSplit(tabId)
    if (tab.favoriteId) return void this.tryModel(() => m.closeTab(tabId)) // a favorite's tab only goes to sleep
    if (how === 'done') this.core.archiveNow([tabId])
    else this.core.closeNow(tabId)
  }

  /** Snooze: the tab leaves the sidebar until `until`, then comes back at the top of its Space. Locked tabs refuse. */
  snoozeTab(tabId: ID, until: number): void {
    const tab = this.core.model.getTab(tabId)
    if (!tab) return
    if (tab.pinned || tab.favoriteId) {
      this.core.pushToast({ id: `locked-${tabId}`, kind: 'locked', text: tab.favoriteId ? "Pinned sites can't be snoozed" : 'Locked', archivedIds: [], tabId: tab.pinned ? tabId : undefined })
      return
    }
    this.closeSplit(tabId)
    this.tryModel(() => this.core.snoozeTab(tabId, until))
  }

  /** ⌥⇧⌘H: native menu of snooze presets for the active tab (the sidebar menu also offers a date picker). */
  private snoozeActiveMenu(): void {
    const tab = this.activeTab()
    if (!tab || tab.pinned) return
    const now = new Date()
    const items = availablePresets(now).map((p) => ({
      label: `${SNOOZE_LABELS[p]}  ·  ${new Date(snoozeUntil(p, now)).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`,
      click: () => this.snoozeTab(tab.id, snoozeUntil(p, new Date())),
    }))
    Menu.buildFromTemplate(items).popup({ window: this.win as unknown as Electron.BrowserWindow })
  }

  /** ⇧⌘M: native menu of Spaces to move the active tab to. */
  private moveActiveToSpaceMenu(): void {
    const m = this.core.model
    const tab = this.activeTab()
    if (!tab) return
    const items = m.spaces
      .filter((s) => s.id !== tab.spaceId)
      .map((s) => ({ label: s.name, click: () => m.moveToSpace(tab.id, s.id) }))
    if (items.length) Menu.buildFromTemplate(items).popup({ window: this.win as unknown as Electron.BrowserWindow })
  }

  // ── Zen (shared/zen.ts) ──────────────────────────────────────────────────
  /** Zen turned focus mode on (so Zen going off turns it back off, and leaves alone one you had on yourself). */
  private zenFocus = false
  /** Right-panel sites Zen muted. */
  private readonly zenMutedPanels = new Set<ID>()

  /**
   * Bring the window in line with the Zen switch and its settings: the calm window (focus mode), tabs on resting
   * sites covered by the card (paused and muted), resting right-panel sites closed and muted. Off: all of it back.
   */
  applyZen(): void {
    const core = this.core
    const on = core.zen
    // Task Zen leaves the window as it is (the right panel must stay in reach); plain Zen clears it.
    const calm = on && !core.zenTask && core.settings.zen.hideChrome
    if (calm && !this.focusMode) {
      this.zenFocus = true
      this.toggleFocusMode()
    } else if (!calm && this.zenFocus) {
      this.zenFocus = false
      if (this.focusMode) this.toggleFocusMode()
    }
    for (const id of this.views.liveIds()) {
      const lt = this.views.get(id)
      const tab = core.model.getTab(id)
      if (!lt || !tab || isInternalUrl(tab.url)) continue
      const at = lt.wc.getURL()
      const resting = lt.runtime.zenBlocked
      if (resting) {
        // Already under the card for an address: it stays there as long as that address rests (applying again,
        // or a changed list of sites, must not lift a card that still holds).
        if (core.zenBlocks(resting)) continue
        lt.wake()
        // A tab whose only address was the resting one never loaded: load it now.
        if (!at || at === 'about:blank') void lt.wc.loadURL(resting).catch(() => {})
      } else if (core.zenBlocks(at || tab.url)) lt.rest(at || tab.url)
    }
    for (const def of this.panels?.list() ?? []) {
      const wcId = this.panels.webContentsIdOf(def.id)
      const wc = wcId === null ? undefined : webContents.fromId(wcId)
      if (core.zenBlocksPanel(def.url)) {
        if (this.panels.isOpen && this.panels.activeId === def.id) this.panels.close()
        if (wc && !wc.isDestroyed()) {
          this.zenMutedPanels.add(def.id)
          wc.setAudioMuted(true)
          void wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code: `document.querySelectorAll('video, audio').forEach((m) => { try { m.pause() } catch {} })` }]).catch(() => {})
        }
      } else if (this.zenMutedPanels.delete(def.id) && wc && !wc.isDestroyed()) wc.setAudioMuted(false)
    }
    // Music: once per Zen, when the state asks for it.
    if (!on) this.zenMusicAsked = false
    else if (core.zenMusic && !this.zenMusicAsked) {
      this.zenMusicAsked = true
      this.startZenMusic()
    }
    this.layout()
    this.broadcastState()
  }

  private zenMusicAsked = false
  private zenMusicTimers: ReturnType<typeof setTimeout>[] = []
  /**
   * Zen asked for music: if nothing is playing, load your first music panel out of sight and press play (the same
   * path as the rail's play button), trying again a few times while the site loads. Never restarts or skips what
   * is already playing. Tests only ever do this against a local page.
   */
  private startZenMusic(): void {
    const playing = () => this.media.current()?.playbackState === 'playing'
    if (playing()) return
    const def = this.panels.list().find((d) => d.kind === 'music')
    if (!def || this.core.zenBlocksPanel(def.url)) return
    if (process.env.LUMEN_TEST && !/^https?:\/\/(127\.0\.0\.1|localhost|[a-z0-9.-]+\.localhost)([:/]|$)/i.test(def.url)) return
    this.panels.warm(def.id)
    for (const t of this.zenMusicTimers) clearTimeout(t)
    this.zenMusicTimers = ZEN_MUSIC_TRIES_MS.map((ms) =>
      setTimeout(() => {
        if (!this.core.zenMusic || this.win.isDestroyed() || playing()) return
        this.panels.control(def.id, 'play')
      }, ms),
    )
  }

  toggleFocusMode(): void {
    this.focusMode = !this.focusMode
    this.edges.forceHidden(this.focusMode)
    this.layout()
    this.broadcastState()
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
    return this.shownPaneIds()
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
    if (model.activeTabId !== this.pipLastActive) {
      const left = this.pipLastActive
      this.pipLastActive = model.activeTabId
      this.autoPip(left, model.activeTabId)
      // Switching away from a fullscreen video ends its fullscreen (as in Chrome).
      const fs = this.htmlFullscreenTab
      if (fs && fs !== model.activeTabId) {
        this.htmlFullscreenTab = null
        const lt = this.views.get(fs)
        if (lt && !lt.wc.isDestroyed()) void lt.wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => {})
      }
    }
    const pageKey = `${model.activeTabId}|${this.activeTab()?.url ?? ''}|${this.activeTab()?.title ?? ''}`
    if (pageKey !== this.lastNotesPage) {
      this.lastNotesPage = pageKey
      this.panels.notesChanged()
    }
    if (this.autofill.showing) this.autofill.tabChanged(model.activeTabId)
    if (this.overlayHost.kind === 'find' && this.find.tabId !== model.activeTabId) this.closeFind()
    for (const id of this.views.liveIds()) {
      const tab = model.getTab(id)
      const partition = tab ? model.getSpace(tab.spaceId)?.partition : undefined
      // Gone, or moved to a Space with a different cookie jar → drop the view; it reloads on demand.
      // Snoozed tabs give their view back too; they reload when they wake.
      if (!tab || tab.snoozedUntil !== undefined || partition !== this.livePartition.get(id)) this.dropView(id)
    }
    // Peek belongs to the page that opened it: switching tab or Space dismisses it.
    const peekState = this.peek.state()
    if (peekState && peekState.openerTabId !== model.activeTabId) this.dropPeek()
    // An extension popup belongs to the tab it opened on.
    const popupTab = extensionPopupTabId(this.win.id)
    if (popupTab !== undefined && popupTab !== model.activeTabId) closeExtensionPopup(this.win.id)

    const active = this.activeTab()
    for (const id of this.shownPaneIds()) {
      const tab = model.getTab(id)
      if (!tab) continue
      const partition = model.getSpace(tab.spaceId)!.partition
      if (!this.views.isLive(id)) {
        getSession(partition)
        // Record bookkeeping BEFORE creating the view: loadURL can emit events synchronously.
        this.livePartition.set(id, partition)
        this.runtime.set(id, { ...IDLE_RUNTIME, live: true })
        this.views.ensureLive(tab, partition)
      }
    }
    const changed = (active?.id ?? null) !== this.shownTabId
    this.shownTabId = active?.id ?? null
    this.layout()
    if (changed && !this.overlayHost.isOpen) this.focusPage()
    this.syncToast()
    this.syncPermission()
    this.broadcastState()
    notifyTabsSynced(this)
  }

  /** Extensions (chrome.tabs.create with active:false): make sure a background tab has a live view. */
  ensureLiveTab(id: ID): LiveTab | undefined {
    const tab = this.core.model.getTab(id)
    const space = tab && this.core.model.getSpace(tab.spaceId)
    if (!tab || !space) return undefined
    if (!this.views.isLive(id)) {
      getSession(space.partition)
      this.livePartition.set(id, space.partition)
      this.runtime.set(id, { ...IDLE_RUNTIME, live: true })
      this.views.ensureLive(tab, space.partition)
    }
    return this.views.get(id)
  }

  /** Extension list push: chrome, overlay and any open internal page (Settings). */
  pushExtensions(payload: import('../shared/extensions').ExtensionsUpdate): void {
    this.pushExtensionsUpdate(payload)
  }

  // ── find in page (⌘F) ───────────────────────────────────────────────────────

  /** The tab being searched and the last query (⌘F again or ⌘G reuses it). */
  private find: { tabId: ID | null; text: string; focus: number } = { tabId: null, text: '', focus: 0 }
  private readonly findWired = new WeakSet<Electron.WebContents>()

  findRect(): Rect {
    const c = this.contentRect
    const w = Math.min(FIND_BAR.width, c.width)
    return { x: c.x + c.width - w - FIND_BAR.margin, y: c.y + FIND_BAR.margin, width: w, height: FIND_BAR.height }
  }

  /** ⌘F: open the find bar on the active tab (or focus it again, text selected). */
  openFind(): void {
    const lt = this.activeLive()
    if (!lt || lt.wc.isDestroyed()) return
    this.find.tabId = this.core.model.activeTabId
    this.find.focus++
    if (this.overlayHost.kind !== 'find') {
      const k = this.overlayHost.kind
      if (k !== null && k !== 'toast' && k !== 'autofill') this.closeOverlay({ animate: false })
      const seq = this.overlayHost.open('find')
      this.layout()
      this.send(this.overlay, 'overlay:show', { kind: 'find', seq, mode: 'navigate', url: '', contentRect: { ...this.findRect(), x: 0, y: 0 }, style: 'solid' })
    } else this.overlay.webContents.focus()
    this.send(this.overlay, 'find:state', { text: this.find.text, focus: this.find.focus })
    if (this.find.text) this.findQuery(this.find.text, true, false)
  }

  /** From the bar: search, or step to the next / previous match. ⌘G / ⇧⌘G with the bar closed reopen it. */
  findQuery(text: string, forward: boolean, findNext: boolean): void {
    const lt = this.activeLive()
    if (!lt || lt.wc.isDestroyed()) return
    this.find.text = text
    this.find.tabId = this.core.model.activeTabId
    const wc = lt.wc
    if (!this.findWired.has(wc)) {
      this.findWired.add(wc)
      wc.on('found-in-page', (_e, r) => {
        if (this.overlayHost.kind === 'find' && r.finalUpdate) this.send(this.overlay, 'find:result', { active: r.activeMatchOrdinal, total: r.matches })
      })
    }
    if (!text) {
      wc.stopFindInPage('clearSelection')
      this.send(this.overlay, 'find:result', null)
      return
    }
    wc.findInPage(text, { forward, findNext })
  }

  /** ⌘G / ⇧⌘G. */
  findStep(forward: boolean): void {
    if (this.overlayHost.kind !== 'find') {
      this.openFind()
      if (!this.find.text) return
    }
    if (this.find.text) this.findQuery(this.find.text, forward, true)
  }

  closeFind(): void {
    if (this.overlayHost.kind === 'find') this.closeOverlay({ animate: false })
  }

  /** Overlay closing (any way): stop highlighting matches, keep the found text selected like Chrome. */
  private stopFind(): void {
    const lt = this.find.tabId ? this.views.get(this.find.tabId) : undefined
    if (lt && !lt.wc.isDestroyed()) lt.wc.stopFindInPage('keepSelection')
    this.find.tabId = null
  }

  // ── auto picture in picture ────────────────────────────────────────────────

  private pipLastActive: ID | null = null
  /** Tabs whose video Lumen popped out (they're exempt from sleep while it floats). */
  private readonly pipTabs = new Set<ID>()

  /**
   * Leaving a tab whose video is playing with sound pops the video out; coming back puts it back. Runs in an
   * isolated world with a user gesture (the switch is one); muted background videos are left alone.
   */
  private autoPip(left: ID | null, entered: ID | null): void {
    if (entered && this.pipTabs.has(entered)) {
      this.pipTabs.delete(entered)
      const lt = this.views.get(entered)
      if (lt && !lt.wc.isDestroyed())
        void lt.wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code: `document.pictureInPictureElement ? document.exitPictureInPicture().then(() => true, () => false) : false` }]).catch(() => {})
    }
    if (!left || !this.core.settings.tabs.autoPictureInPicture || this.shownPaneIds().includes(left)) return
    const lt = this.views.get(left)
    if (!lt || lt.wc.isDestroyed() || !this.core.model.getTab(left)) return
    const code = `(() => {
      if (document.pictureInPictureElement || !document.pictureInPictureEnabled) return false
      const v = [...document.querySelectorAll('video')].find((v) => !v.paused && !v.ended && !v.muted && v.volume > 0 && v.readyState > 2 && v.videoWidth > 0 && !v.disablePictureInPicture)
      if (!v) return false
      return v.requestPictureInPicture().then(() => true, () => false)
    })()`
    void lt.wc
      .executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code }], true)
      .then((ok) => {
        if (ok === true && this.core.model.activeTabId !== left) this.pipTabs.add(left)
      })
      .catch(() => {})
  }

  // ── right panel: page notes and Claude ─────────────────────────────────────

  private lastNotesPage = ''
  /** Pages the Notes panel has shown (key → page), so a late save lands on the page it was typed for. */
  private readonly notePages = new Map<string, { url: string; title: string; private: boolean }>()

  /** Notes panel: which view, the note open in My notes, and the My notes search (kept while the app runs). */
  private notesView: NotesView = 'page'
  private openMyNote: string | null = null
  private myNotesQuery = ''

  /** Leaving the open note (another note, the list, the other view): a note left empty is dropped. */
  private leaveMyNote(): void {
    if (this.openMyNote) this.core.dropMyNoteIfEmpty(this.openMyNote)
    this.openMyNote = null
  }

  /** ⇧⌘E / New note: the right panel opens on Notes → My notes with a fresh note, ready to type. */
  newMyNote(): void {
    this.leaveMyNote()
    this.notesView = 'mine'
    this.myNotesQuery = ''
    this.openMyNote = this.core.createMyNote().id
    this.panels.selectNotes()
    if (!this.edges.view(this.panelSide).visible) this.edges.toggle(this.panelSide)
    this.panels.notesChanged()
  }

  notesState(): NotesUiState {
    const tab = this.activeTab()
    const key = tab ? noteKey(tab.url) : null
    let current: NotesUiState['current'] = null
    if (tab && key) {
      const priv = this.core.isPrivateTab(tab.id)
      const title = tab.customTitle ?? tab.title ?? tab.url
      this.notePages.set(key, { url: tab.url, title, private: priv })
      if (this.notePages.size > 200) this.notePages.delete(this.notePages.keys().next().value!)
      current = { key, url: tab.url, title, text: priv ? '' : (this.core.note(key)?.text ?? ''), private: priv }
    }
    const recent = this.core
      .recentNotes()
      .filter((n) => n.key !== key)
      .map((n) => ({ key: n.key, url: n.url, title: n.title, preview: notePreview(n.text), updatedAt: n.updatedAt }))
    const open = this.openMyNote ? this.core.myNote(this.openMyNote) : null
    if (!open) this.openMyNote = null
    const mine = this.core.myNotes(this.myNotesQuery).map((n) => ({ id: n.id, title: myNoteTitle(n.text), snippet: myNoteSnippet(n.text), updatedAt: n.updatedAt }))
    return { current, recent, view: this.notesView, mine, open: open ? { id: open.id, text: open.text, updatedAt: open.updatedAt } : null, query: this.myNotesQuery }
  }

  /**
   * "Ask Claude about this page": the page's text (or just your selection) goes into Claude's message box in the
   * right panel, ready for your question. Uses the clipboard for one paste and puts your previous text back.
   */
  async sendPageToClaude(): Promise<void> {
    const lt = this.activeLive()
    const toast = (text: string) => this.core.pushToast({ id: 'claude', kind: 'info', text, archivedIds: [] })
    if (!lt || lt.wc.isDestroyed() || !/^https?:/i.test(lt.wc.getURL())) return toast('Open a web page first')
    let page: { title: string; url: string; text: string; selection: boolean }
    try {
      page = await lt.wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [
        {
          code: `(() => { const sel = String(getSelection() || '').trim(); const t = sel || (document.body ? document.body.innerText : ''); return { title: document.title, url: location.href, text: t.slice(0, ${CLAUDE_PAGE_MAX_CHARS}), selection: !!sel } })()`,
        },
      ])
    } catch {
      return toast('Could not read this page')
    }
    const head = page.selection ? `From "${page.title}" (${page.url}):` : `Here is a page I'm reading: "${page.title}" (${page.url})`
    const message = `${head}

${page.text.trim() || '(The page has no readable text; it may be a PDF or an image.)'}

`
    this.panels.select(CLAUDE_PANEL_ID)
    if (!this.edges.view(this.panelSide).visible) this.edges.toggle(this.panelSide)
    // Wait for claude.ai's message box (the panel may be loading for the first time).
    const findBox = `(() => { const el = document.querySelector('div[contenteditable="true"]'); if (!el) return false; el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true })()`
    let wc: Electron.WebContents | undefined
    for (let i = 0; i < CLAUDE_BOX_WAIT_TRIES; i++) {
      const id = this.panels.webContentsIdOf(CLAUDE_PANEL_ID)
      wc = id === null ? undefined : webContents.fromId(id)
      if (wc && !wc.isDestroyed() && !wc.isLoading()) {
        wc.focus()
        const ok = await wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code: findBox }]).catch(() => false)
        if (ok) break
      }
      wc = undefined
      await new Promise((r) => setTimeout(r, CLAUDE_BOX_WAIT_MS))
    }
    if (!wc) {
      await clipboard.writeText(message)
      return toast('Copied the page. Sign in to Claude in the right panel, then paste it')
    }
    const before = await snapshotClipboard()
    await clipboard.writeText(message)
    wc.paste()
    // Put back whatever you had copied.
    setTimeout(() => {
      if (before) void clipboard.write(before).catch(() => {})
    }, CLAUDE_CLIPBOARD_RESTORE_MS)
  }

  // ── built-in passwords: account picker / save card (passive overlay, never steals typing) ──

  /** Called by AutofillController. Uses the overlay layer only when it is free (or already showing a card / toast). */
  private showAutofillCard(card: AutofillCard, rect: Rect): boolean {
    const k = this.overlayHost.kind
    if (k !== null && k !== 'toast' && k !== 'autofill') return false
    this.autofillCard = { card, rect }
    if (k !== 'autofill') {
      const seq = this.overlayHost.open('autofill', { focus: false })
      this.layout()
      this.send(this.overlay, 'overlay:show', { kind: 'autofill', seq, mode: 'navigate', url: '', contentRect: { ...rect, x: 0, y: 0 }, style: 'solid' })
    } else this.layout()
    this.send(this.overlay, 'autofill:card', card)
    return true
  }

  private hideAutofillCard(): void {
    this.autofillCard = null
    if (this.overlayHost.kind !== 'autofill') return
    this.send(this.overlay, 'overlay:hide')
    this.overlayHost.close({ refocus: false })
    this.layout()
    this.syncToast()
    this.syncPermission()
  }

  /** The page's sign-in field (lumen:pw-field) / form submit (lumen:pw-submit), from ipc.ts. */
  passwordField(tabId: ID, msg: PwFieldMsg): void {
    this.autofill.field(tabId, msg)
  }
  passwordSubmitted(tabId: ID, msg: PwSubmitMsg): void {
    this.autofill.submitted(tabId, msg)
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

  // ── permission prompts: a card at the top of the page card (active tab) or of the right panel (its active page) ──

  /** WebContents id of the right panel's active page while the panel is on screen. */
  private shownPanelWcId(): number | null {
    if (!this.panels || !this.edges?.view(this.panelSide).visible) return null
    const id = this.panels.activeId
    return id ? this.panels.webContentsIdOf(id) : null
  }

  /** True when the prompt on screen was asked by the right panel's page (not the tab). */
  private panelPrompt(): boolean {
    const g = this.permissions.currentGroup()
    return g !== null && g === this.shownPanelWcId()
  }

  permissionRect(): Rect {
    const c = this.panelPrompt() && this.panelFrame ? this.panelFrame : this.contentRect
    const w = Math.min(420, c.width)
    const h = this.permissions.current()?.sources ? 460 : 236 // card + room for its soft shadow
    return { x: Math.round(c.x + (c.width - w) / 2), y: c.y + 8, width: w, height: Math.min(h, c.height) }
  }

  /** Show the active tab's oldest prompt when no other overlay is open (a toast steps aside). */
  private syncPermission(): void {
    const cur = this.permissions.current()
    const k = this.overlayHost.kind
    // A floating panel stays while its page waits for an answer.
    const hold = cur !== null && this.panelPrompt()
    if (hold !== this.panelPromptHeld) {
      this.panelPromptHeld = hold
      this.edges.hold(this.panelSide, 'permission', hold)
    }
    if (cur && (k === null || k === 'toast' || k === 'permission')) {
      if (k !== 'permission') {
        const seq = this.overlayHost.open('permission')
        this.layout()
        this.send(this.overlay, 'overlay:show', { kind: 'permission', seq, mode: 'navigate', url: '', contentRect: { ...this.permissionRect(), x: 0, y: 0 }, style: 'solid' })
      } else this.layout()
      this.send(this.overlay, 'permission:prompt', cur)
    } else if (!cur && k === 'permission') {
      this.send(this.overlay, 'permission:prompt', null)
      this.send(this.overlay, 'overlay:hide')
      this.overlayHost.close()
      this.layout()
      this.syncToast()
    }
  }

  private panelPromptHeld = false

  private dropView(id: ID): void {
    this.pipTabs.delete(id)
    this.media.remove({ kind: 'tab', id })
    void this.views.discard(id)
    if (!this.core.model.getTab(id)) this.views.forget(id)
    this.runtime.delete(id)
    this.livePartition.delete(id)
  }

  // ── split view ─────────────────────────────────────────────────────────────

  /** The active Space's split, cleaned against existing tabs. */
  get split(): SplitLayout | null {
    const spaceId = this.core.model.activeSpaceId
    if (!spaceId) return null
    const raw = this.core.session.splits?.[spaceId]
    if (!raw) return null
    const ids = new Set(this.core.model.openTabs.filter((t) => t.spaceId === spaceId).map((t) => t.id))
    return sanitize(raw, [...ids])
  }

  private setSplit(spaceId: ID, split: SplitLayout | null): void {
    const splits = { ...(this.core.session.splits ?? {}) }
    if (split) splits[spaceId] = split
    else delete splits[spaceId]
    this.core.updateSession({ splits })
    this.sync()
  }

  /** Split is shown only while one of its tabs is the active tab. */
  private shownSplit(): SplitLayout | null {
    const split = this.split
    const active = this.core.model.activeTabId
    return split && active && split.tabIds.includes(active) ? split : null
  }

  /** Tab ids currently on screen, left to right. */
  shownPaneIds(): ID[] {
    const split = this.shownSplit()
    if (split) return this.paneLayout().map((p) => p.id)
    const id = this.core.model.activeTabId
    return id ? [id] : []
  }

  /** Pane rects (window coords) for what's on screen. */
  paneLayout(): { id: ID; index: number; row: number; rect: Rect }[] {
    const fs = this.htmlFullscreenTab
    if (fs && this.views.get(fs)) {
      const { width, height } = this.win.getContentBounds()
      return [{ id: fs, index: 0, row: 0, rect: { x: 0, y: 0, width, height } }]
    }
    const split = this.shownSplit()
    if (split) return placePanes(this.contentRect, split).map((p) => ({ id: split.tabIds[p.index]!, ...p }))
    const id = this.core.model.activeTabId
    return id ? [{ id, index: 0, row: 0, rect: this.contentRect }] : []
  }

  openSplit(anchorId: ID, otherId: ID, at: 'left' | 'right'): void {
    const anchor = this.core.model.getTab(anchorId)
    if (!anchor || anchorId === otherId) return
    const s = anchor.spaceId
    const base = this.split ?? addPane(null, anchorId, 'left', s)
    const next = addPane(base.tabIds.includes(anchorId) ? base : addPane(base, anchorId, 'left', s), otherId, at, s)
    if (next.tabIds.length === base.tabIds.length && !base.tabIds.includes(otherId)) {
      this.core.pushToast({ id: `split-full-${Date.now()}`, kind: 'info', text: `Split view holds up to ${MAX_PANES} tabs`, archivedIds: [] })
      return
    }
    this.setSplit(s, next)
    if (this.core.model.activeTabId !== anchorId) this.core.model.activateTab(anchorId)
  }

  /** ⇧⌘= / "Open in split view": pair a tab with the most recently used other tab in its Space. */
  openInSplit(tabId?: ID): void {
    const m = this.core.model
    const id = tabId ?? m.activeTabId
    const tab = id ? m.getTab(id) : undefined
    if (!tab) return
    const active = m.activeTabId
    if (active && active !== tab.id) return this.openSplit(active, tab.id, 'right')
    const other = m.openTabs
      .filter((t) => t.spaceId === tab.spaceId && t.id !== tab.id && t.snoozedUntil === undefined) // locked tabs and Favorites can be a pane too
      .sort((a, b) => b.lastFocusedAt - a.lastFocusedAt)[0]
    if (other) this.openSplit(tab.id, other.id, 'right')
  }

  /** `axis: 'col'` drags the gutter right of tab index `gutter`; `'row'` drags the gutter between the rows. */
  splitResize(gutter: number, deltaPx: number, axis: 'col' | 'row' = 'col'): void {
    const split = this.split
    if (!split) return
    const content = this.contentRect
    if (axis === 'row') return this.setSplit(split.spaceId, resizeRows(split, deltaPx, content.height))
    const row = gridRows(content, split.tabIds.length).find((r) => gutter >= r.start && gutter < r.start + r.count)
    if (!row) return
    this.setSplit(split.spaceId, resizeSplit(split, gutter, deltaPx, content.width, undefined, undefined, row))
  }

  /** Swap two panes (default: the first two). */
  splitSwap(a?: ID, b?: ID): void {
    const split = this.split
    if (!split) return
    this.setSplit(split.spaceId, swapSplit(split, a ?? split.tabIds[0]!, b ?? split.tabIds[1]!))
  }

  closeSplit(tabId?: ID): void {
    const split = this.split
    if (!split) return
    this.setSplit(split.spaceId, tabId ? removePane(split, tabId) : null)
  }

  // ── native context menus ──────────────────────────────────────────────────────
  /** LUMEN_TEST: the open menu (no native popup in tests: it would block the main loop) and how to pick from it. */
  testMenu: { items: MenuSpec[]; pick: (path: number[] | null) => void } | null = null

  /**
   * Sidebar context menus are native: the sidebar sits UNDER the page views (pinned) or in a view as narrow as the
   * card (floating), so an HTML submenu past its edge was hidden. A native menu draws above everything.
   */
  popupMenu(items: MenuSpec[]): Promise<number[] | null> {
    this.testMenu?.pick(null) // (tests) a new menu replaces one left open
    return new Promise((resolve) => {
      let done = false
      const finish = (path: number[] | null) => {
        if (done) return
        done = true
        this.testMenu = null
        resolve(path)
      }
      const build = (list: MenuSpec[], prefix: number[]): Menu =>
        Menu.buildFromTemplate(
          list.map((it, i) =>
            it.separator
              ? { type: 'separator' as const }
              : it.submenu
              ? { label: it.label, enabled: !it.disabled && it.submenu.length > 0, submenu: build(it.submenu, [...prefix, i]) }
              : { label: it.label, enabled: !it.disabled, sublabel: it.secondary, click: () => finish([...prefix, i]) },
          ),
        )
      const menu = build(items, [])
      if (process.env.LUMEN_TEST && !process.env.LUMEN_NATIVE_MENU) {
        this.testMenu = { items, pick: finish }
        return
      }
      // The item's click can arrive just after the close callback: give it a moment before reporting "nothing".
      menu.popup({ window: this.win, callback: () => setTimeout(() => finish(null), 50) })
    })
  }

  // ── two-finger swipe back / forward ─────────────────────────────────────────
  private swipeNav: { tabId: ID; timer: NodeJS.Timeout | null } | null = null

  /** A page's preload reports swipe progress / release: slide the page, show the arrow, navigate on commit. */
  navSwipe(tabId: ID, msg: NavSwipeMsg): void {
    if (!this.core.settings.tabs.swipeNavigation) return
    const live = this.views.get(tabId)
    const pane = this.paneLayout().find((p) => p.id === tabId)
    if (!live || !pane) return
    const h = live.wc.navigationHistory
    const can = msg.dir === 'back' ? h.canGoBack() : h.canGoForward()
    if (this.swipeNav?.timer) clearTimeout(this.swipeNav.timer)
    this.swipeNav = { tabId, timer: null }
    const rect = pane.rect
    const place = (shift: number) => {
      if (!this.views.get(tabId)) return
      live.view.setBounds({ ...rect, x: Math.round(rect.x + shift) })
    }
    const sign = msg.dir === 'back' ? 1 : -1
    if (msg.kind === 'progress') {
      // Nothing to go to: a small resistance nudge only, no arrow.
      const shift = sign * (can ? msg.amount : msg.amount * 0.15) * NAV_SWIPE.maxShiftPx
      place(shift)
      this.send(this.chrome, 'nav:swipe', can ? { dir: msg.dir, amount: msg.amount, rect, shift, armed: msg.amount >= 1 } : null)
      return
    }
    if (msg.commit && can) {
      if (msg.dir === 'back') live.back()
      else live.forward()
    }
    // Slide back into place (stepped: a native animated setBounds can leave the view unpainted on macOS).
    const from = live.view.getBounds().x - rect.x
    const frames = Math.max(1, Math.round((NAV_SWIPE.settleMs * this.core.settings.appearance.motionScale) / 16))
    let i = 0
    const step = () => {
      i++
      const t = i / frames
      place(from * (1 - t) * (1 - t))
      if (i < frames && this.swipeNav?.tabId === tabId) {
        this.swipeNav.timer = setTimeout(step, 16)
        return
      }
      this.swipeNav = null
      this.send(this.chrome, 'nav:swipe', null)
      this.layout()
    }
    this.send(this.chrome, 'nav:swipe', null)
    step()
  }

  // drag a sidebar tab over the page: show edge drop zones, drop to split
  private dropZone: 'left' | 'right' | null = null

  dragOverPage(p: { tabId: ID; x: number; y: number } | null): void {
    const zone = p ? edgeDropTarget({ x: p.x, y: p.y }, this.contentRect) : null
    if (zone === this.dropZone && (zone !== null) === (this.overlayHost.kind === 'dropzones')) return
    this.dropZone = zone
    if (!p) {
      if (this.overlayHost.kind === 'dropzones') this.closeOverlay()
      return
    }
    const seq = this.overlayHost.kind === 'dropzones' ? this.overlayHost.currentSeq : this.overlayHost.open('dropzones', { focus: false })
    this.layout()
    this.send(this.overlay, 'overlay:show', {
      kind: 'dropzones', seq, mode: 'navigate', url: '', contentRect: this.contentRect, style: 'solid', dropzone: zone, edgeFraction: EDGE_FRACTION,
    })
  }

  dropOnPage(p: { tabId: ID; x: number; y: number }): void {
    const zone = edgeDropTarget({ x: p.x, y: p.y }, this.contentRect)
    this.dragOverPage(null)
    const active = this.core.model.activeTabId
    if (!zone || !active || active === p.tabId) return
    const tab = this.core.model.getTab(p.tabId)
    if (!tab || tab.spaceId !== this.core.model.getTab(active)?.spaceId) return
    this.openSplit(active, p.tabId, zone)
  }

  private focusPage(): void {
    const lt = this.activeLive()
    if (lt && !showsCard(lt.runtime)) lt.wc.focus()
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
    // Card edges in window coords. Next to a docked sidebar/panel the card sits flush (its own padding is the gap).
    // The tab sidebar's rail is part of its docked width; a kept rail keeps its strip while the column is hidden.
    const strip = (side: EdgeSide) => {
      const rail = side === this.tabsSide ? SPACE_RAIL_PX : 0
      // A docked right panel reserves only its icon rail until a site is open beside it.
      if (side === this.panelSide && this.docked(side) && this.panels && !this.panels.isOpen) return PANEL_RAIL_WIDTH
      return this.docked(side) ? Math.round(this.edges.view(side).width) + rail : side === this.tabsSide && this.railKept ? rail : 0
    }
    const lw = strip('left')
    const rw = strip('right')
    const left = lw ? lw : inset
    const right = rw ? width - rw : width - inset
    // Tabs across the top: the tab bar sits between the window's top inset and the page card.
    const bar = this.tabBarHeight
    return {
      x: left + border,
      y: inset + bar + border,
      width: Math.max(0, right - left - 2 * border),
      height: Math.max(0, height - 2 * inset - bar - 2 * border),
    }
  }

  /** Height the top tab bar takes above the page card. The bar is always there (owner's choice); tabs.layout only decides whether the sidebar lists the tabs as well. */
  get tabBarHeight(): number {
    return TAB_STRIP_PX
  }

  /** A tab's element is in HTML fullscreen (video): it fills the window above everything (see wireInput). */
  htmlFullscreenTab: ID | null = null

  /** Inner corner radius of the page view (card radius minus its hairline). */
  get pageRadius(): number {
    if (this.htmlFullscreenTab) return 0
    const a = this.core.settings.appearance
    return a.pageInset > 0 ? Math.max(0, a.radius - 1) : 0
  }

  layout(): void {
    const { width, height } = this.win.getContentBounds()
    const full = { x: 0, y: 0, width, height }
    this.chrome.setBounds(full)
    const k = this.overlayHost.kind
    this.overlay.setBounds(
      k === 'sidebar' ? (this.sidebarPageTools ? full : this.floatingSidebarRect()) : k === 'toast' ? this.toastRect() : k === 'autofill' && this.autofillCard ? this.autofillCard.rect : k === 'find' ? this.findRect() : k === 'permission' ? this.permissionRect() : k === null && this.overlayPrimed ? this.primedOverlayRect() : full,
    )
    if (process.platform === 'darwin')
    {
      // Window buttons belong to the sidebar actually on screen: docked, or floating in the overlay.
      const tabs = this.edges.view(this.tabsSide)
      this.windowButtonsShown = !this.htmlFullscreenTab && tabs.visible && (!tabs.floating || k === 'sidebar')
      this.win.setWindowButtonVisibility(this.windowButtonsShown)
    }
    // A side docking/undocking resizes the page card: glide it in sync with the sidebar.
    const dock = { left: this.docked('left'), right: this.docked('right') }
    let anim: BoundsAnimation | undefined
    if (this.lastDock && (dock.left !== this.lastDock.left || dock.right !== this.lastDock.right) && !this.reduced()) {
      const opening = (dock.left && !this.lastDock.left) || (dock.right && !this.lastDock.right)
      anim = this.motion(opening)
    }
    this.lastDock = dock
    this.views.show(this.paneLayout(), this.pageRadius, anim)
    this.layoutPanel(anim)
    if (this.peekAttached) {
      this.win.contentView.addChildView(this.peekAttached) // always above the overlay's scrim and bar
      this.peek.layout(this.contentRect, anim)
    }
    if (this.extPopupView) this.win.contentView.addChildView(this.extPopupView) // above the overlay's frame
    const fsView = this.htmlFullscreenTab ? this.views.get(this.htmlFullscreenTab)?.view : undefined
    if (fsView) this.win.contentView.addChildView(fsView) // fullscreen video: above the panel, overlay and chrome
  }

  private lastDock: { left: boolean; right: boolean } | null = null

  /** Reduced motion: no slides (the renderer fades instead; native views can only move, so they jump). */
  private reduced(): boolean {
    const sys = (systemPreferences as { getAnimationSettings?: () => { prefersReducedMotion: boolean } }).getAnimationSettings?.()
    return reducedMotion(this.core.settings, !!sys?.prefersReducedMotion)
  }

  /** Native bounds animation matching the CSS tokens: open = decelerate, close = accelerate. */
  /** Where the right panel frame is right now (during a stepped slide), and the slide in progress. */
  private panelPos: Rect | null = null
  private panelStepTimer: NodeJS.Timeout | null = null
  private panelStepTo: Rect | null = null
  private cancelPanelStep(): void {
    if (this.panelStepTimer) clearInterval(this.panelStepTimer)
    this.panelStepTimer = null
    this.panelStepTo = null
  }
  /** Stepped slide of the right panel frame + page (plain setBounds each ~16ms; see layoutPanelInner). */
  private stepPanel(from: Rect, to: Rect, ms: number, curve: 'out' | 'inout'): void {
    this.cancelPanelStep()
    const webFor = (r: Rect) => panelWebRect(r, this.panelSide)
    if (ms <= 0) {
      this.panels.slideTo(to, webFor(to))
      this.panelPos = to
      return
    }
    this.panelStepTo = to
    const start = performance.now()
    const step = () => {
      const target = this.panelStepTo ?? to
      const t = Math.min(1, (performance.now() - start) / ms)
      const k = curve === 'out' ? 1 - (1 - t) ** 3 : easeInOut(t)
      const r = {
        x: Math.round(from.x + (target.x - from.x) * k),
        y: Math.round(from.y + (target.y - from.y) * k),
        width: Math.round(from.width + (target.width - from.width) * k),
        height: Math.round(from.height + (target.height - from.height) * k),
      }
      this.panels.slideTo(r, webFor(r))
      this.panelPos = r
      if (t >= 1) this.cancelPanelStep()
    }
    this.panelStepTimer = setInterval(step, 16)
    step()
  }

  /** Right panel slide-out: its own setting (scaled like every motion), so it never snaps shut. */
  private panelCloseMs(): number {
    if (this.reduced()) return 0
    return Math.round(this.core.settings.rightPanel.closeMs * motionScale(this.core.settings))
  }

  private motion(opening: boolean): BoundsAnimation {
    return opening
      ? { duration: openMs(this.core.settings), easing: 'ease-out' }
      : { duration: closeMs(this.core.settings), easing: 'ease-in' }
  }

  /** Right panel slide state: was it on screen last layout, and a pending hide after the slide-out. */
  private panelShown = false
  private panelHideTimer: NodeJS.Timeout | null = null

  /**
   * Right panel: docked (page shrinks), floating (over the page), hidden — or the Now Playing pill.
   * Showing slides it in from just past the window edge; hiding slides it out first and only then
   * hides the views (music keeps playing). Coming back mid-slide retargets from where it is.
   */
  private layoutPanel(pageAnim?: BoundsAnimation): void {
    this.layoutPanelInner(pageAnim)
    const shown = this.panelShownSize()
    if (shown !== this.sentPanelSize) {
      this.sentPanelSize = shown
      this.panels?.refresh() // the Expand button follows the shown size
    }
  }
  private sentPanelSize: PanelSize | null = null

  /** Panel size state: what was last laid out, the expanded-hold, and a page click dismissing it. */
  /** Last target frame of the right panel (window coordinates). */
  panelFrame: Rect | null = null
  private lastPanelSize: PanelSize = 'mini'
  private lastPanelOpen = false
  private panelHeld = false
  private panelDismissed = false

  /** Remembered size of the active panel, except Mini while a pinned panel's expansion is dismissed. */
  panelShownSize(): PanelSize {
    if (!this.panels) return 'mini'
    if (!this.panels.isOpen) return 'mini' // only the rail shows
    const size = this.panels.activeSize()
    if (this.panelDismissed && this.edges.view(this.panelSide).mode === 'pinned') return 'mini'
    return size
  }

  /** Expanded panels never auto-hide: hold the edge open until collapsed or dismissed. */
  private syncPanelHold(want: boolean): void {
    if (want === this.panelHeld) return
    this.panelHeld = want
    this.edges.hold(this.panelSide, 'expanded', want)
  }

  /** A click on the page dismisses an expanded panel (auto: lets it hide; pinned: back to Mini). */
  private onPageMouseDown(): void {
    this.panels.closeForm() // an abandoned add/rename form must not keep a floating panel open
    if (this.panelDismissed || !this.edges.view(this.panelSide).visible || this.panels.activeSize() === 'mini') return
    this.panelDismissed = true
    this.layout() // releases the expanded hold
    this.edges.endPeek(this.panelSide) // a keyboard peek ends too
  }

  private layoutPanelInner(pageAnim?: BoundsAnimation): void {
    if (!this.panels) return
    const { width, height } = this.win.getContentBounds()
    const v = this.edges.view(this.panelSide)
    const rp = this.core.settings.rightPanel
    const size = this.panelShownSize()
    // Floating (and every expanded size): an inset rounded card that curves with the window corners.
    // Docked Mini: flush with the edge.
    const floating = v.floating || size !== 'mini'
    const inset = floating ? this.core.settings.appearance.pageInset : 0
    const open = this.panels.isOpen
    const frame = open
      ? panelFrameRect({
          size,
          side: this.panelSide,
          window: { width, height },
          inset,
          miniWidth: v.width,
          content: this.contentRect,
          wideFraction: rp.wideFraction,
          maxFraction: rp.maxFraction,
        })
      : railFrameRect({ side: this.panelSide, window: { width, height }, inset })
    const webRectFor = (r: Rect) => panelWebRect(r, this.panelSide)
    const off = { ...frame, x: this.panelSide === 'right' ? width + inset : -frame.width - inset }
    this.panelFrame = frame
    this.panels.setCornerRadius(floating ? this.core.settings.appearance.radius : 0)
    const slide = !this.reduced()
    // A size change on screen glides with the sidebar motion (grow = open curve, shrink = close curve).
    const order: PanelSize[] = ['mini', 'wide', 'full']
    const prevSize = this.lastPanelSize
    this.lastPanelSize = size
    if (v.visible && this.panelShown && prevSize !== size && slide && !pageAnim)
      pageAnim = this.motion(order.indexOf(size) > order.indexOf(prevSize))
    // Opening a site from the rail (or closing back to it) glides the same way.
    const wasOpen = this.lastPanelOpen
    this.lastPanelOpen = open
    if (v.visible && this.panelShown && wasOpen !== open && slide && !pageAnim) pageAnim = this.motion(open)
    this.syncPanelHold(v.visible && size !== 'mini' && !this.panelDismissed)

    // The right panel never uses macOS's native animated setBounds: after one animated move, later plain moves of
    // that view stopped rendering (blank close slide, blank Now Playing pill; verified with slow-motion captures).
    // Every slide is stepped here instead (~60 fps of plain moves).
    if (v.visible) {
      if (this.panelHideTimer) {
        clearInterval(this.panelHideTimer) // reverse a slide-out in progress, from where it is
        this.panelHideTimer = null
        this.stepPanel(this.panelPos ?? off, frame, openMs(this.core.settings), 'out')
      } else if (!this.panelShown && slide) {
        this.panels.layout({ frame: off, web: webRectFor(off), visible: true }) // start just off-screen
        this.panelPos = off
        this.stepPanel(off, frame, openMs(this.core.settings), 'out')
      } else if (this.panelStepTimer) {
        this.panelStepTo = frame // a slide in progress: just retarget it
      } else if (pageAnim && this.panelPos && (this.panelPos.x !== frame.x || this.panelPos.width !== frame.width)) {
        this.panels.layout({ frame: this.panelPos, web: webRectFor(this.panelPos), visible: true })
        this.stepPanel(this.panelPos, frame, pageAnim.duration, 'inout')
      } else {
        this.panels.layout({ frame, web: webRectFor(frame), visible: true })
        this.panelPos = frame
      }
      if (!this.panelShown) this.verifyPanelShown()
      this.panelShown = true
    } else {
      if (this.panelShown && slide && !this.panelHideTimer) {
        // Stepped slide-out (~60 fps of plain moves). macOS does not render a native animated move whose
        // destination is outside the window: the panel vanished at once (verified with slow-motion captures).
        this.cancelPanelStep()
        const panelClose = Math.max(1, this.panelCloseMs())
        const from = this.panelPos ?? frame
        const start = performance.now()
        const step = () => {
          const t = Math.min(1, (performance.now() - start) / panelClose)
          const k = easeInOut(t)
          const r = { ...from, x: Math.round(from.x + (off.x - from.x) * k) }
          this.panels.slideTo(r, webRectFor(r))
          this.panelPos = r
          if (t >= 1 && this.panelHideTimer) {
            clearInterval(this.panelHideTimer)
            this.panelHideTimer = null
            this.panelShown = false
            this.layoutPanel()
          }
        }
        this.panelHideTimer = setInterval(step, 16)
        step()
      } else if (!this.panelHideTimer) {
        this.panelShown = false
        this.panelDismissed = false // next reveal opens at the remembered size again
        // It just hid: the site that was open stays open (owner, 2026-12-05), so the next hover shows it again
        // without another click on its icon. Clicking its icon in the rail is what closes it to the rail alone.
        if (this.panelPrimed && slide) this.panels.layout({ frame: off, web: webRectFor(off), visible: true }) // warm, off-screen
        else this.panels.layout({ frame, web: webRectFor(frame), visible: false })
      }
    }
    // A panel view created while an overlay is open must not cover it.
    if (this.overlayHost.isOpen) this.win.contentView.addChildView(this.overlay)
  }

  /**
   * Shortly after the right panel is revealed (or another site is picked), check it really is on screen: the strip
   * frame and the active page are visible, where the layout put them, and producing frames. If not, lay it out again
   * and force a repaint. The chrome renderer is the control: when it is not painting either (window covered or
   * minimised) there is no verdict. Logged to the edge trace when enabled.
   */
  private verifyPanelShown(): void {
    if (!this.panels) return
    if (this.panelVerifyTimer) clearTimeout(this.panelVerifyTimer)
    this.panelVerifyTimer = setTimeout(async () => {
      this.panelVerifyTimer = null
      const settled = () =>
        !this.win.isDestroyed() && this.edges.view(this.panelSide).visible && !this.panelStepTimer && !this.panelHideTimer
      if (!settled()) return
      const s = this.panels.shown()
      const want = this.panelFrame
      const same = (a: Rect | undefined, b: Rect | null) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
      const frame = s.frame?.probe?.()
      const page = s.page?.probe?.()
      const frameOk = s.visible && (!s.frame?.probe || (!!frame && frame.visible && same(frame.bounds, want)))
      const pageOk = !s.page?.probe || (!!page && page.visible && same(page.bounds, s.webRect))
      const RAF = 'new Promise((r) => requestAnimationFrame(() => r(true)))'
      const control = Promise.race([
        this.chrome.webContents.executeJavaScript(RAF).then(() => true, () => false),
        new Promise<false>((r) => setTimeout(() => r(false), PANEL_PAINT_MS)),
      ])
      const [chromePaints, framePaints, pagePaints] = await Promise.all([
        control,
        s.frame?.paints?.(PANEL_PAINT_MS) ?? true,
        s.page?.paints?.(PANEL_PAINT_MS) ?? true,
      ])
      if (!settled()) return
      const paintOk = !chromePaints || (framePaints && pagePaints)
      const ok = frameOk && pageOk && paintOk
      this.edgeTrace?.({ ev: 'panel-verify', ok, hostVisible: s.visible, frameOk, pageOk, chromePaints, framePaints, pagePaints, frame, page, want })
      this.panelVerify = { checks: this.panelVerify.checks + 1, heals: this.panelVerify.heals + (ok ? 0 : 1) }
      if (ok) return
      this.edgeTrace?.({ ev: 'panel-heal' })
      this.panelShown = true
      this.layoutPanel()
      this.panels.heal()
    }, openMs(this.core.settings) + 250)
  }
  private panelVerifyTimer: NodeJS.Timeout | null = null
  /** How often the shown-panel check ran and how often it had to repair (diagnostics and tests). */
  panelVerify = { checks: 0, heals: 0 }

  /** Floating Now Playing pill: bottom of the window, hugging the panel's edge. */
  pillRect(): Rect {
    const { width, height } = this.win.getContentBounds()
    const w = 300
    const h = 64 // pill + room for its soft shadow
    const inset = this.core.settings.appearance.pageInset + 12
    return { x: this.panelSide === 'right' ? width - w - inset : inset, y: height - h - inset, width: w, height: h }
  }

  /** Panel IPC is only accepted from this window's panel frame renderer. */
  ownsPanelFrame(sender: Electron.WebContents): boolean {
    return this.panels.ownsFrameWebContents(sender.id)
  }

  /** Map a WebContents id to a media source (tab or panel) for the Now Playing hub. */
  mediaSourceFor(wcId: number): { source: { kind: 'tab' | 'panel'; id: ID }; title: string } | null {
    const panelId = this.panels.panelIdForWebContents(wcId)
    if (panelId) return { source: { kind: 'panel', id: panelId }, title: this.panels.list().find((p) => p.id === panelId)?.title ?? '' }
    for (const id of this.views.liveIds()) {
      if (this.views.get(id)?.wc.id === wcId) return { source: { kind: 'tab', id }, title: this.core.model.getTab(id)?.title ?? '' }
    }
    return null
  }

  setSidebar(patch: { width?: number; collapsed?: boolean }): void {
    if (patch.width !== undefined) this.edges.setWidth(this.tabsSide, patch.width)
    if (patch.collapsed !== undefined) this.edges.setMode(this.tabsSide, patch.collapsed ? 'auto' : 'pinned')
    this.layout()
    this.broadcastState()
  }

  // ── state ─────────────────────────────────────────────────────────────────

  snapshot(): UiState {
    const m = this.core.model
    const parked = this.core.zenParked
    return {
      platform: process.platform,
      settings: this.core.settings,
      sidebar: { ...this.sidebar },
      spaces: [...m.spaces],
      profiles: this.core.profiles.list(),
      // Task Zen: parked tabs are simply left out here (the model keeps them exactly as they are), a kept subpage
      // whose parent is parked is shown on its own, a group or folder with nothing left to show is left out, and
      // only pinned sites on the task's sites are shown.
      folders: parked.size ? m.folders.filter((f) => !m.openTabs.some((t) => t.folderId === f.id) || m.openTabs.some((t) => t.folderId === f.id && !parked.has(t.id))) : [...m.folders],
      favorites: this.core.zenTask ? this.favoriteViews().filter((f) => !this.core.zenBlocks(f.url)) : this.favoriteViews(),
      upNext: this.core.calendar.upNext,
      zen: this.core.zen,
      zenTask: this.core.zenTask,
      zenClock: this.core.zenClock,
      clippings: this.core.clippings,
      tabs: m.openTabs
        .filter((t) => !parked.has(t.id))
        .map((t) => ({ ...t, ...(t.parentId && parked.has(t.parentId) ? { parentId: null } : {}), ...(this.runtime.get(t.id) ?? IDLE_RUNTIME) })),
      activeSpaceId: this.traceSpace(m.activeSpaceId ?? ''),
      rail: { width: SPACE_RAIL_PX, keptVisible: this.railKept },
      activeTabId: m.activeTabId,
      activeTabBySpace: m.activeTabsBySpace(),
      toasts: this.core.toasts,
      // Phase 2.75 placeholders until the edge/panel/split modules are integrated
      edges: { left: this.edges.view('left'), right: this.edges.view('right') },
      split: this.shownSplit(),
      splitPanes: this.shownSplit() ? this.paneLayout() : undefined,
      panels: this.panels.list(),
      activePanelId: this.panels.activeId,
      nowPlaying: this.media.current(),
      focusMode: this.focusMode,
      peek: this.peek?.state() ?? null,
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
      // The panel frame mirrors settings too (theme, accent, motion), read-only.
      for (const fid of this.panels.frameWebContentsIds()) {
        const frame = webContents.fromId(fid)
        if (frame && !frame.isDestroyed()) frame.send('state:update', st)
      }
      // Internal pages (lumen://settings) mirror state too, so their controls and theme follow changes
      // made anywhere (their own controls, menus, theme import). Web tabs never get this.
      for (const id of this.views.liveIds()) {
        const lt = this.views.get(id)
        if (lt?.internal && !lt.wc.isDestroyed()) lt.wc.send('state:update', st)
      }
    })
  }

  // ── floating tab sidebar (auto-hide reveal) ──────────────────────────────

  /** Where the floating tab sidebar sits, in window coordinates. */
  floatingSidebarRect(): Rect {
    const { width, height } = this.win.getContentBounds()
    // The card sits inset inside this strip; extra room on the page side keeps its soft shadow unclipped.
    // A kept rail already sits at the edge: the tab column floats next to it. Otherwise the rail is part of the floating sidebar.
    const rail = this.railKept ? SPACE_RAIL_PX : 0
    const w = Math.min(Math.round(this.edges.view(this.tabsSide).width) + (this.railKept ? 0 : SPACE_RAIL_PX) + this.floatShadowRoom(), width - rail)
    return { x: this.tabsSide === 'left' ? rail : width - rail - w, y: 0, width: w, height }
  }

  /** Inset on the page side of a floating card + room for its shadow. */
  private floatShadowRoom(): number {
    return this.core.settings.appearance.pageInset + 16
  }

  /** Floating panel renderers report holds/hover so auto-hide never hides mid-drag or mid-typing. */
  edgeHold(side: EdgeSide, reason: string, on: boolean): void {
    this.edges.hold(side, reason, on)
  }
  private tracedSpace = ''
  /** Diagnostics: one `space` line whenever the Space shown to the window changes (a stuck switch shows as a gap). */
  private traceSpace(id: string): string {
    if (id !== this.tracedSpace) {
      this.edgeTrace?.({ ev: 'space', from: this.tracedSpace, to: id })
      this.tracedSpace = id
    }
    return id
  }

  /**
   * Opt-in diagnostics (launch with LUMEN_EDGE_TRACE=1): every pointer sample, hover/hold report and edge decision with
   * the machine's state, appended to <userData>/edge-trace.log (rotated at 8MB). Off by default; nothing is recorded.
   */
  private readonly edgeTrace: ((e: Record<string, unknown>) => void) | null = createEdgeTrace()

  edgePointer(side: EdgeSide, inside: boolean): void {
    // While an e2e test drives a simulated cursor, ignore hover reports from the real mouse.
    if (this.testCursor !== undefined) return
    this.edges.pointerInside(side, inside)
  }
  /** ⌘S / ⌥⌘S from before-input-event: press cycles auto→peek→pinned; holding peeks until release. */
  edgeKey(id: CommandId, phase: 'down' | 'up', repeat: boolean): void {
    const side = id === 'sidebar.toggle' ? this.tabsSide : this.panelSide
    if (phase === 'down') this.edges.keyDown(side, repeat)
    else this.edges.keyUp(side)
  }

  edgeView(side: EdgeSide): EdgeView {
    return this.edges.view(side)
  }

  // ── overlay ───────────────────────────────────────────────────────────────

  openOverlay(kind: OverlayKind, mode: OverlayShowPayload['mode'] = 'navigate'): void {
    if (kind !== 'sidebar' && kind !== 'toast' && this.overlayHost.kind === 'sidebar') this.releaseFloatingSidebar(`replaced:${kind}`)
    if (kind !== 'find' && this.overlayHost.kind === 'find') this.stopFind()
    if (this.sidebarPageTools) {
      this.sidebarPageTools = false
      this.send(this.overlay, 'pagetools:inline', null)
    }
    if (kind !== 'autofill' && this.overlayHost.kind === 'autofill') {
      this.autofillCard = null
      this.autofill.dropped()
    }
    if (this.exiting) this.finishClose()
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
    // The floating sidebar can open while another app is active (hover): show it without taking focus from that app.
    const seq = this.overlayHost.open(kind, kind === 'sidebar' && !this.win.isFocused() ? { focus: false } : {})
    this.overlayPrimed = false
    this.pendingOpen = { seq, t0 }
    this.layout()
    const url = mode === 'navigate' ? (this.activeTab()?.url ?? '') : ''
    this.send(this.overlay, 'overlay:show', { kind, seq, mode, url, contentRect, style })
    // The floating sidebar's backdrop was captured while the edge was primed (primeSnapshot): nothing is
    // captured, encoded or sent during its slide. A keyboard reveal without a fresh one refreshes it after the slide.
    if (kind === 'sidebar') {
      if (style === 'glass' && performance.now() - this.primeSnapshotAt > 2000) setTimeout(() => this.primeSnapshot(), openMs(this.core.settings) + 40)
      return
    }
    if (style === 'glass' && kind !== 'peek' && kind !== 'extensions' && kind !== 'pageTools' && kind !== 'extensionPopup' && kind !== 'extensionPermission' && live && !showsCard(live.runtime)) void this.sendSnapshot(live, seq, contentRect, capture)
  }

  /** Animated overlay exit in progress (floating sidebar): hidden only after the renderer's transitionend. */
  private exiting: { seq: number; timer: NodeJS.Timeout } | null = null

  closeOverlay(opts: { animate?: boolean } = {}): void {
    const kind = this.overlayHost.kind
    if (kind === 'peek') return this.closePeek()
    if (kind === 'permission') return this.permissions.dismissCurrent() // Esc / click-away = Block this time
    if (kind === 'extensionPopup') return closeExtensionPopup(this.win.id)
    if (kind === 'extensionPermission') {
      const cur = this.extPrompts[0]
      if (cur) this.denyExtensionPrompt(cur.requestId)
      return this.dismissExtensionPermission(cur?.requestId ?? '')
    }
    if (kind === 'sidebar' && opts.animate !== false) {
      if (this.exiting) return
      const seq = this.overlayHost.currentSeq
      // Safety net: if transitionend never arrives, hide anyway shortly after the close duration.
      const timer = setTimeout(() => this.finishOverlayExit(seq), closeMs(this.core.settings) + 150)
      this.exiting = { seq, timer }
      this.send(this.overlay, 'overlay:exit', { seq })
      return
    }
    this.finishClose()
  }

  /** Renderer reports its exit transition ended (or the safety timer fired). */
  finishOverlayExit(seq: number): void {
    if (!this.exiting || this.exiting.seq !== seq) return
    clearTimeout(this.exiting.timer)
    this.exiting = null
    this.finishClose()
  }

  /** Reverse an exit in progress (cursor came back): the panel glides back from where it is. */
  private cancelOverlayExit(): boolean {
    if (!this.exiting) return false
    clearTimeout(this.exiting.timer)
    const { seq } = this.exiting
    this.exiting = null
    this.send(this.overlay, 'overlay:enter', { seq })
    return true
  }

  private finishClose(): void {
    if (this.exiting) {
      clearTimeout(this.exiting.timer)
      this.exiting = null
    }
    this.pendingOpen = null
    const wasToast = this.overlayHost.kind === 'toast'
    if (this.overlayHost.kind === 'autofill') {
      this.autofillCard = null
      this.autofill.dropped()
    }
    if (this.overlayHost.kind === 'find') this.stopFind()
    if (this.sidebarPageTools) {
      this.sidebarPageTools = false
      this.send(this.overlay, 'pagetools:inline', null)
    }
    this.send(this.overlay, 'overlay:hide')
    this.overlayHost.close({ refocus: !wasToast })
    this.layout() // restores full-window overlay bounds and traffic-light visibility
    if (this.overlayHost.kind === null) this.releaseFloatingSidebar('closed')
    if (!wasToast) this.syncToast() // a toast that stepped aside comes back
    this.syncPermission() // a prompt that waited for this overlay
    this.syncExtensionPermission()
    // Cursor still near the hidden edge: keep the overlay warm for the next reveal.
    if (this.overlayHost.kind === null && this.edges.primed(this.tabsSide)) this.onEdgePrimed(this.tabsSide, true)
  }

  overlayPainted(seq: number): void {
    if (this.pendingOpen?.seq !== seq) return
    this.metrics.lastOpenToPaintMs = performance.now() - this.pendingOpen.t0
    this.pendingOpen = null
  }

  private primeSnapshotAt = -Infinity
  /** Capture the page region behind the floating sidebar ahead of a reveal (seq 0 = primed backdrop). */
  private async primeSnapshot(): Promise<void> {
    const live = this.activeLive()
    if (!live || showsCard(live.runtime) || this.core.settings.appearance.glass.overlayStyle !== 'glass') return
    const f = this.floatingSidebarRect()
    const cr = this.contentRect
    const capture = { x: Math.max(0, f.x - cr.x), y: 0, width: f.width, height: f.height }
    try {
      const img = await live.wc.capturePage(capture)
      if (img.isEmpty()) return
      const { width } = img.getSize()
      const small = img.resize({ width: Math.max(16, Math.round(width * this.core.settings.appearance.glass.snapshotScale)), quality: 'good' })
      this.primeSnapshotAt = performance.now()
      this.send(this.overlay, 'overlay:snapshot', { seq: 0, dataUrl: `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`, rect: { x: 0, y: 0, width: f.width, height: f.height } })
    } catch {
      // mid-navigation: keep the previous backdrop
    }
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

  /**
   * Run a ⌘T palette result. Open tabs switch (any Space) instead of duplicating; everything else
   * opens a new tab in the current Space. The palette closes and focus returns to the page.
   */
  /** Trail page: go to a step. Its tab if that is still on the page, else a new tab. */
  openTrailStep(id: number): void {
    const step = this.core.db.trail.get(id)
    if (!step || !/^https?:/i.test(step.url)) return
    const m = this.core.model
    const tab = m.getTab(step.tabId)
    if (tab && tab.url === step.url && tab.snoozedUntil === undefined) return void m.activateTab(tab.id)
    m.createTab({ url: step.url })
  }

  // ── Live clippings ────────────────────────────────────────────────────────
  private clipTimer: ReturnType<typeof setInterval> | null = null
  private clipBusy = false
  /** When each clipping's page was last loaded out of sight (so a page that fails is not retried every minute). */
  private readonly clipTried = new Map<string, number>()

  /** View, Pin Part of This Page: point at a piece of the page; a click pins it to the tab bar. */
  async clipFromPage(): Promise<void> {
    const toast = (text: string) => this.core.pushToast({ id: `clip-${Date.now()}`, kind: 'info', text, archivedIds: [] })
    const lt = this.activeLive()
    const tab = lt && this.core.model.getTab(lt.id)
    if (!lt || !tab || !/^https?:/i.test(tab.url)) return toast('Open a web page first, then pin a part of it')
    if (this.core.isPrivateTab(tab.id)) return toast('Parts of Incognito pages are not pinned')
    if (this.core.clippings.length >= MAX_CLIPPINGS) return toast(`The tab bar holds up to ${MAX_CLIPPINGS} clippings. Remove one first.`)
    lt.wc.focus()
    const picked: unknown = await lt.wc.executeJavaScriptInIsolatedWorld(CLIP_WORLD, [{ code: clipPickerScript() }]).catch(() => null)
    const p = picked as { selector?: unknown; text?: unknown } | null
    if (!p || typeof p.selector !== 'string' || !p.selector || p.selector.length > MAX_CLIP_SELECTOR || !clipText(p.text)) return
    const now = this.core.model.getTab(tab.id) ?? tab // the address may have changed while picking
    const clip: Clipping = { id: randomUUID(), url: now.url, title: now.customTitle ?? now.title, spaceId: now.spaceId, selector: p.selector, text: clipText(p.text), updatedAt: Date.now() }
    this.core.setClippings([...this.core.clippings, clip])
    toast(`Pinned to the tab bar: ${clip.text}`)
    this.startClippings()
  }

  /** Click on a clipping: go to a tab on its page, or open the page. */
  openClipping(id: string): void {
    const clip = this.core.clippings.find((c) => c.id === id)
    if (!clip) return
    const m = this.core.model
    const tab = m.openTabs.find((t) => sameClipPage(t.url, clip.url) && t.snoozedUntil === undefined)
    if (tab) return void m.activateTab(tab.id)
    m.createTab({ url: clip.url })
  }

  startClippings(): void {
    if (this.clipTimer || !this.core.clippings.length) return
    this.clipTimer = setInterval(() => void this.refreshClippings(), CLIP_TICK_MS)
    this.clipTimer.unref?.()
  }

  /**
   * Read every clipping again (or just `only`, right now): from an open tab on its page when there is one, else by
   * loading the page out of sight when it is older than settings.clippings.refreshMinutes. One at a time.
   */
  async refreshClippings(only?: string): Promise<void> {
    if (this.clipBusy) return
    this.clipBusy = true
    try {
      for (const clip of this.core.clippings) {
        if (only && clip.id !== only) continue
        const now = Date.now()
        const open = this.core.model.openTabs.find((t) => sameClipPage(t.url, clip.url) && !!this.views.get(t.id) && !this.runtime.get(t.id)?.loading)
        let text: string | null
        if (open) {
          const v: unknown = await this.views.get(open.id)!.wc.executeJavaScriptInIsolatedWorld(CLIP_WORLD, [{ code: clipReadScript(clip.selector) }]).catch(() => null)
          text = typeof v === 'string' ? v : null
        } else {
          if (!only && !clipIsStale(clip, now, this.core.settings.clippings.refreshMinutes, this.clipTried.get(clip.id))) continue
          const space = this.core.model.spaces.find((s) => s.id === clip.spaceId)
          if (!space || space.private) continue
          this.clipTried.set(clip.id, now)
          text = await readClipInBackground(clip.url, space.partition, clip.selector)
        }
        const cur = this.core.clippings
        const i = cur.findIndex((c) => c.id === clip.id)
        if (i < 0) continue // removed meanwhile
        const next = applyClipRead(cur[i]!, text, Date.now())
        if (next !== cur[i]) this.core.setClippings(cur.map((c, j) => (j === i ? next : c)))
      }
    } finally {
      this.clipBusy = false
    }
  }

  // ── Scenes ────────────────────────────────────────────────────────────────
  /** Scroll positions to put back when a scene's tab first finishes loading. */
  private readonly sceneScroll = new Map<ID, number>()

  /** The active Space's tabs in the order they are shown (a tab, then its subpages; folders after their position). */
  private sceneTabs(): Tab[] {
    const m = this.core.model
    const space = m.activeSpaceId
    const all = m.openTabs.filter((t) => t.spaceId === space && !t.favoriteId && t.snoozedUntil === undefined)
    const folderOrder = new Map(m.folders.map((f) => [f.id, f.order]))
    const pos = (t: Tab) => (t.folderId ? (folderOrder.get(t.folderId) ?? 0) : t.order)
    const tops = all.filter((t) => !t.parentId).sort((a, b) => Number(b.pinned) - Number(a.pinned) || pos(a) - pos(b) || Number(!!a.folderId) - Number(!!b.folderId) || a.order - b.order)
    return tops.flatMap((t) => [t, ...all.filter((c) => c.parentId === t.id).sort((a, b) => a.order - b.order)])
  }

  /** Save the active Space's arrangement under `name` (a scene with that name is replaced). */
  async saveScene(name: string): Promise<void> {
    const toast = (text: string) => this.core.pushToast({ id: `scene-${Date.now()}`, kind: 'info', text, archivedIds: [] })
    if (!name.trim()) return toast('To save a scene, type “scene” and a name in the command bar')
    const m = this.core.model
    if (m.activeSpaceId && this.core.privateSpaceIds().has(m.activeSpaceId)) return toast('Incognito tabs are not saved in scenes')
    const tabs = this.sceneTabs()
    const scroll = await Promise.all(
      tabs.map(async (t) => {
        const lt = this.views.get(t.id)
        if (!lt) return undefined
        const y: unknown = await lt.wc.executeJavaScriptInIsolatedWorld(LUMEN_READ_WORLD, [{ code: 'Math.round(window.scrollY)' }]).catch(() => undefined)
        return typeof y === 'number' ? y : undefined
      }),
    )
    const scene = makeScene({
      id: randomUUID(),
      name,
      now: Date.now(),
      tabs: tabs.map((t, i) => ({ id: t.id, url: t.url, title: t.customTitle ?? t.title, scrollY: scroll[i] })),
      activeId: m.activeTabId,
      splitIds: this.split?.tabIds,
      panelId: this.panels?.isOpen ? this.panels.activeId : null,
    })
    if (!scene) return toast('There are no web pages here to save')
    this.core.setScenes(addScene(this.core.scenes, scene))
    toast(`Saved scene “${scene.name}” (${scene.tabs.length} ${scene.tabs.length === 1 ? 'tab' : 'tabs'})`)
  }

  /** Open a scene in the active Space: its tabs as a group named after it, then the split view and the panel. */
  openScene(id: string): void {
    const scene = this.core.scenes.find((x) => x.id === id)
    if (!scene) return
    const m = this.core.model
    const made = scene.tabs.map((t) => {
      const tab = m.createTab({ url: t.url, activate: false, intoFolder: false })
      if (t.scrollY) this.sceneScroll.set(tab.id, t.scrollY)
      return tab.id
    })
    m.createFolder({ name: scene.name, tabIds: made, group: true })
    const active = made[scene.active ?? 0] ?? made[0]
    if (active) m.activateTab(active)
    const panes = (scene.split ?? []).map((i) => made[i]).filter((x): x is ID => !!x)
    for (let i = 1; i < panes.length; i++) this.openSplit(panes[i - 1]!, panes[i]!, 'right')
    if (panes.length >= 2 && active && panes.includes(active)) m.activateTab(active)
    if (scene.panelId && this.panels?.has(scene.panelId)) this.panels.select(scene.panelId)
  }

  executePalette(action: PaletteAction): void {
    const m = this.core.model
    const openNew = (url: string) => {
      if (isInternalUrl(url)) return this.openInternal(internalPageUrl(url))
      const tab = m.createTab({ url })
      this.typedNav.add(tab.id) // chosen in the palette = typed (frecency bonus)
    }
    this.closeOverlay()
    switch (action.kind) {
      case 'switchTab':
        if (m.getTab(action.tabId)) m.activateTab(action.tabId)
        return
      case 'findInTab':
        if (!m.getTab(action.tabId)) return
        m.activateTab(action.tabId)
        // The find bar opens on the match, so the text is highlighted where it is on the page.
        this.find.text = action.text
        return this.openFind()
      case 'open':
      case 'go':
        return openNew(action.url)
      case 'search':
        return openNew(resolveInput(action.query, searchTemplate(this.core.settings)).url)
      case 'restoreArchived':
        this.core.restoreArchived([action.id])
        if (m.getTab(action.id)) m.activateTab(action.id)
        return
      case 'command':
        return this.run(action.id)
      case 'activateSpace':
        return m.activateSpace(action.spaceId)
      case 'createSpace': {
        const used = new Set(m.spaces.map((x) => x.color))
        const color = SPACE_PALETTE.find((c) => !used.has(c)) ?? SPACE_PALETTE[0]!
        const sp = m.createSpace({ name: 'New Space', color })
        m.activateSpace(sp.id)
        return
      }
      case 'saveScene':
        return void this.saveScene(action.name)
      case 'openScene':
        return this.openScene(action.id)
      case 'deleteScene': {
        const sc = this.core.scenes.find((x) => x.id === action.id)
        if (!sc) return
        this.core.setScenes(this.core.scenes.filter((x) => x.id !== action.id))
        return this.core.pushToast({ id: `scene-${Date.now()}`, kind: 'info', text: `Deleted scene “${sc.name}”`, archivedIds: [] })
      }
      case 'setTheme':
        this.core.setSettings({ appearance: { theme: action.theme } })
        return
    }
  }

  /**
   * ⌘T "In open pages": which loaded tabs contain this text, with a short excerpt. Nothing is kept: each page is asked
   * now, in an isolated world. Private Spaces, Lumen's own pages and crashed or unloaded tabs are skipped.
   */
  async searchPageText(query: string): Promise<PageContentMatch[]> {
    const q = query.trim()
    if (!this.core.settings.palette.searchPageText || q.length < PAGE_SEARCH_MIN_CHARS) return []
    const priv = this.core.privateSpaceIds()
    const code = pageSearchScript(q)
    const asked = this.core.model.openTabs
      .filter((t) => !priv.has(t.spaceId) && /^https?:/i.test(t.url))
      .map(async (t): Promise<PageContentMatch | null> => {
        const lt = this.views.get(t.id)
        if (!lt || lt.wc.isDestroyed() || lt.runtime.crashed) return null
        try {
          const raw = await Promise.race([
            lt.wc.executeJavaScriptInIsolatedWorld(PAGE_SEARCH_WORLD, [{ code }]) as Promise<unknown>,
            new Promise<null>((r) => setTimeout(() => r(null), PAGE_SEARCH_TIMEOUT_MS)),
          ])
          if (!isRawPageMatch(raw)) return null
          return { tabId: t.id, spaceId: t.spaceId, title: t.customTitle || t.title || t.url, url: t.url, faviconUrl: t.faviconUrl, ...contentSnippet(raw) }
        } catch {
          return null // the page went away mid-question
        }
      })
    const found = (await Promise.all(asked)).filter((m): m is PageContentMatch => m !== null)
    // The tab in front first, then the most recently used.
    const active = this.core.model.activeTabId
    const used = new Map(this.core.model.openTabs.map((t) => [t.id, t.lastFocusedAt ?? 0]))
    return found.sort((a, b) => Number(b.tabId === active) - Number(a.tabId === active) || (used.get(b.tabId) ?? 0) - (used.get(a.tabId) ?? 0)).slice(0, PAGE_SEARCH_MAX_RESULTS)
  }

  // ── sidebar extras: page outline, now playing, recent pages ──────────────────

  /** Headings (h1–h3) of the active tab's page, read now in an isolated world. Lumen's own pages have none. */
  async pageOutline(): Promise<OutlineItem[]> {
    const lt = this.activeLive()
    if (!lt || lt.internal || lt.wc.isDestroyed() || lt.runtime.crashed || !/^https?:/i.test(lt.wc.getURL())) return []
    try {
      const raw = await Promise.race([
        lt.wc.executeJavaScriptInIsolatedWorld(PAGE_OUTLINE_WORLD, [{ code: outlineScript() }]) as Promise<unknown>,
        new Promise<null>((r) => setTimeout(() => r(null), PAGE_SEARCH_TIMEOUT_MS)),
      ])
      return sanitizeOutline(raw)
    } catch {
      return []
    }
  }

  jumpToHeading(index: number): void {
    const lt = this.activeLive()
    if (!lt || lt.wc.isDestroyed()) return
    void lt.wc.executeJavaScriptInIsolatedWorld(PAGE_OUTLINE_WORLD, [{ code: outlineJumpScript(index) }]).catch(() => {})
    lt.wc.focus()
  }

  /** The sidebar's Now playing card: act on whatever is playing, in a tab or in a right-panel site. */
  controlNowPlaying(action: 'toggle' | 'next' | 'previous' | 'reveal'): void {
    const np = this.media.current()
    if (!np) return
    const { source } = np
    if (action === 'reveal') {
      if (source.kind === 'tab') {
        if (this.core.model.getTab(source.id)) this.core.model.activateTab(source.id)
      } else {
        this.panels.select(source.id)
        if (!this.edges.view(this.panelSide).visible) this.edges.toggle(this.panelSide)
      }
      return
    }
    const media: MediaAction = action === 'toggle' ? (np.playbackState === 'playing' ? 'pause' : 'play') : action
    if (source.kind === 'panel') return this.panels.control(source.id, media)
    const lt = this.views.get(source.id)
    if (lt && !lt.wc.isDestroyed()) controlMedia(webContentsTarget(lt.wc), media, process.platform)
  }

  /** "Continue": the latest pages from history that are not open now. Empty in a private Space. */
  recentPages(): RecentPage[] {
    const space = this.core.model.activeSpaceId
    if (!space || this.core.privateSpaceIds().has(space)) return []
    return recentPages(this.core.db.history.recent(RECENT_SCAN), this.core.model.openTabs.map((t) => t.url))
  }

  /** Push a fresh palette index to this window's overlay (it ranks locally). */
  pushPaletteIndex(index: import('../shared/palette').PaletteIndex): void {
    this.send(this.overlay, 'palette:index', index)
  }

  /** Open Settings (optionally at a category: "privacy" → lumen://settings#privacy), reusing an open Settings tab. */
  openSettings(section?: string): void {
    const m = this.core.model
    const url = section ? `${SETTINGS_URL}#${section}` : SETTINGS_URL
    // Exact Settings match (the hash may differ); never another internal page like downloads or welcome.
    const existing = m.tabs.find((t) => t.url === SETTINGS_URL || t.url.startsWith(`${SETTINGS_URL}#`))
    if (existing) {
      if (section) {
        m.updateTabMeta(existing.id, { url })
        void this.views.get(existing.id)?.wc.executeJavaScript(`location.hash = ${JSON.stringify(section)}`).catch(() => {})
      }
      return m.activateTab(existing.id)
    }
    m.createTab({ url })
  }

  /** Focus the open lumen:// page tab with this exact URL (any Space), else open it in the current Space. */
  openInternal(url: string): void {
    if (url === SETTINGS_URL) return this.openSettings() // its tab URL may carry a #section
    const m = this.core.model
    const existing = m.tabs.find((t) => t.url === url)
    if (existing) return m.activateTab(existing.id)
    m.createTab({ url })
  }

  /** chrome.sidePanel.open: show an extension page in the right panel (revealing it if hidden). */
  showExtensionPanel(url: string, title: string, partition: string): void {
    this.panels.addTransient(url, title, partition)
    if (!this.edges.view(this.panelSide).visible) this.edges.toggle(this.panelSide)
  }

  /** chrome.permissions.request card (null dismisses). The overlay UI draws it; the answer comes via 'extensions:respondPermission'. */
  pushExtensionPermission(p: import('../shared/extensions').ExtensionPermissionPrompt | null): void {
    if (!this.win.isDestroyed()) this.send(this.overlay, 'extensions:permissionPrompt', p)
  }

  /** Download list push: chrome (sidebar indicator) and any open internal page (lumen://downloads). */
  pushDownloads(payload: import('../shared/downloads').DownloadsPayload): void {
    if (this.win.isDestroyed()) return
    this.send(this.chrome, 'downloads:update', payload)
    this.send(this.overlay, 'downloads:update', payload) // the floating sidebar lives in the overlay
    for (const id of this.views.liveIds()) {
      const lt = this.views.get(id)
      if (lt?.internal && !lt.wc.isDestroyed()) lt.wc.send('downloads:update', payload)
    }
  }

  navigate(input: string, opts: { newTab?: boolean; tabId?: ID } = {}): void {
    // lumen:// pages only ever open in their own privileged view, never inside a web tab.
    if (isInternalUrl(input.trim())) return this.openInternal(internalPageUrl(input))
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

  // ── Favorites ──────────────────────────────────────────────────────────────

  /** Tiles for the active Space's profile (none in private / Quick Search Spaces). */
  private favoriteViews(): FavoriteView[] {
    const m = this.core.model
    const profileId = m.activeSpaceId ? this.core.favoriteProfileOf(m.activeSpaceId) : null
    if (!profileId) return []
    return this.core.favorites.list(profileId).map((f) => {
      const tab = m.favoriteTab(f.id)
      const rt = tab ? this.runtime.get(tab.id) : undefined
      const np = tab ? this.media.of({ kind: 'tab', id: tab.id }) : null
      return {
        ...f,
        tabId: tab?.id ?? null,
        away: !!tab && favoriteAway(f.url, tab.url),
        audible: rt?.audible ?? false,
        loading: rt?.loading ?? false,
        badge: (tab && unreadFromTitle(tab.title)) || undefined,
        media: np && np.playbackState !== 'none' ? { title: np.title, artist: np.artist || undefined, playing: np.playbackState === 'playing' } : undefined,
      }
    })
  }

  /** Add a favorite from a tab or URL; a private Space explains why it can't. */
  addFavorite(input: { tabId?: ID; url?: string; title?: string; index?: number }): Favorite | null {
    const fav = this.core.addFavorite(input)
    if (!fav) {
      const spaceId = (input.tabId ? this.core.model.getTab(input.tabId)?.spaceId : undefined) ?? this.core.model.activeSpaceId
      const sp = spaceId ? this.core.model.getSpace(spaceId) : undefined
      this.core.pushToast({
        id: 'favorite-refused',
        kind: 'info',
        text: sp?.private ? "Private Spaces can't pin sites" : 'Only web pages can be pinned',
        archivedIds: [],
      })
    }
    return fav
  }

  /** A Favorite's menu, "Open in split view": the Favorite's tab becomes a pane beside the tab you are on. */
  splitFavorite(id: string): void {
    const before = this.core.model.activeTabId
    const r = this.core.openFavorite(id) // wakes it (and brings its tab into this Space) if needed
    if (!r) return
    if (before && before !== r.tabId && this.core.model.getTab(before)) this.openSplit(before, r.tabId, 'right')
    else this.openInSplit(r.tabId)
  }

  openFavorite(id: string): void {
    const r = this.core.openFavorite(id)
    if (r && !r.created) this.closeSplit(r.tabId)
  }

  /** "Back to <domain>": load the favorite's home URL in its tab. */
  /** The play / pause button on a favorite's tile: toggle its tab's media without switching to it. */
  toggleFavoriteMedia(id: string): void {
    const tab = this.core.model.favoriteTab(id)
    const lt = tab ? this.views.get(tab.id) : undefined
    if (!tab || !lt || lt.wc.isDestroyed()) return
    const playing = this.media.of({ kind: 'tab', id: tab.id })?.playbackState === 'playing'
    controlMedia(webContentsTarget(lt.wc), playing ? 'pause' : 'play', process.platform)
  }

  resetFavorite(id: string): void {
    const r = this.core.resetFavorite(id)
    if (!r) return
    this.core.model.activateTab(r.tabId)
    this.views.get(r.tabId)?.navigate(r.url)
  }

  returnHome(tabId: ID): void {
    const url = this.core.model.returnHome(tabId)
    this.core.model.activateTab(tabId)
    this.views.get(tabId)?.navigate(url)
  }

  /**
   * Free memory by hand: unload every page that is not on screen, not playing sound and not in picture-in-picture.
   * The tabs stay where they are and load again (same scroll position) when opened. Never run automatically.
   */
  unloadOtherTabs(): number {
    const active = this.core.model.activeTabId
    const playing = new Set(this.audibleTabIds())
    const ids = this.views.liveIds().filter((id) => id !== active && !playing.has(id) && !this.pipTabs.has(id) && !this.views.isAttached(id))
    for (const id of ids) {
      this.media.remove({ kind: 'tab', id })
      this.runtime.delete(id)
      this.livePartition.delete(id)
      void this.views.discard(id, { saveScroll: true })
    }
    this.core.pushToast({ id: `unload-${Date.now()}`, kind: 'info', text: ids.length ? `Unloaded ${ids.length} ${ids.length === 1 ? 'tab' : 'tabs'}. They load again when you open them` : 'Nothing to unload', archivedIds: [] })
    if (ids.length) this.broadcastState()
    return ids.length
  }

  setMuted(tabId: ID, muted: boolean): void {
    this.views.get(tabId)?.setMuted(muted)
  }

  run(id: CommandId): void {
    const model = this.core.model
    const live = this.activeLive()
    const wc = live?.wc
    if (/^space\.[1-9]$/.test(id)) {
      model.activateSpaceByIndex(Number(id.slice(6)) - 1)
      return
    }
    switch (id) {
      case 'tab.new':
        // ⌘T: the command palette (toggle). ⌘L stays the plain address bar.
        if (this.overlayHost.kind === 'palette') return this.closeOverlay()
        return this.openOverlay('palette', 'newTab')
      case 'tab.close':
        if (model.activeTabId) this.closeTab(model.activeTabId, this.core.settings.tabs.closeBehavior)
        return
      case 'tab.reopen':
        this.core.reopenLast()
        return
      case 'tab.favorite': {
        const t = this.activeTab()
        if (!t) return
        if (t.favoriteId) this.core.removeFavorite(t.favoriteId)
        else this.addFavorite({ tabId: t.id })
        return
      }
      case 'tab.readLater': {
        const t = this.activeTab()
        if (t) this.saveReadLater(t.id)
        return
      }
      case 'tabs.unloadOthers':
        this.unloadOtherTabs()
        return
      case 'tab.lock': {
        const t = this.activeTab()
        if (t) t.pinned ? model.unlockTab(t.id) : model.lockTab(t.id)
        return
      }
      case 'tab.indent':
        if (model.activeTabId) this.tryModel(() => model.indent(model.activeTabId!))
        return
      case 'tab.outdent':
        if (model.activeTabId) this.tryModel(() => model.outdent(model.activeTabId!))
        return
      case 'tab.moveToSpace':
        return this.moveActiveToSpaceMenu()
      case 'tab.snooze':
        return this.snoozeActiveMenu()
      case 'peek.expand':
        return this.peek.expand('tab')
      case 'space.moveUp':
      case 'space.moveDown':
        if (model.activeSpaceId) this.tryModel(() => model.moveSpace(model.activeSpaceId!, id === 'space.moveUp' ? -1 : 1))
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
        if (!t) return
        clipboard.writeText(t.url)
        this.core.pushToast({ id: `copied-${Date.now()}`, kind: 'info', text: 'Copied URL', archivedIds: [] })
        return
      }
      case 'nav.back':
        return live?.back()
      case 'nav.forward':
        return live?.forward()
      case 'nav.reload':
      case 'nav.hardReload': {
        // A focused right-panel page (Spotify, Notes site…) reloads itself, not the tab beside it.
        const focused = webContents.getFocusedWebContents()
        const panelId = focused ? this.panels.panelIdForWebContents(focused.id) : null
        if (panelId && this.panels.reload(panelId, id === 'nav.hardReload')) return
        return this.reload(undefined, id === 'nav.hardReload')
      }
      case 'sidebar.toggle':
        return this.edges.toggle(this.tabsSide)
      case 'rightPanel.toggle':
        return this.edges.toggle(this.panelSide)
      case 'appearance.toggleStyle':
        return void this.core.setSettings({ appearance: { style: nextWindowStyle(this.core.settings.appearance.style) } })
      case 'tabs.toggleLayout':
        return void this.core.setSettings({ tabs: { layout: this.core.settings.tabs.layout === 'horizontal' ? 'vertical' : 'horizontal' } })
      case 'zen.toggle':
        return this.core.toggleZen()
      case 'focus.toggle':
        return this.toggleFocusMode()
      case 'split.open':
        return this.openInSplit()
      case 'split.close':
        return this.closeSplit()
      case 'space.next':
      case 'space.prev': {
        model.nextSpace(id === 'space.next' ? 1 : -1)
        return
      }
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
      case 'settings.open':
        return this.openSettings()
      case 'space.quickSearch':
        return this.toggleQuickSearch()
      case 'extensions.passwordManager':
        void this.openPasswordManager()
        return
      case 'tab.incognito':
        return this.openIncognito()
      case 'page.askClaude':
        return void this.sendPageToClaude()
      case 'notes.new':
        return this.newMyNote()
      case 'page.translate':
        return this.translateActive()
      case 'page.tools':
        return this.openPageTools()
      case 'find.open':
        return this.openFind()
      case 'find.next':
        return this.findStep(true)
      case 'find.prev':
        return this.findStep(false)
      case 'space.new':
        return this.sendSidebarIntent({ kind: 'newSpace' }, { needsColumn: false })
      case 'folder.new':
        if (model.activeSpaceId) this.sendSidebarIntent({ kind: 'newFolder', spaceId: model.activeSpaceId }, { needsColumn: true })
        return
      case 'downloads.open':
        return this.openInternal(DOWNLOADS_URL)
      case 'trail.open':
        return this.openInternal(TRAIL_URL)
      case 'page.clip':
        return void this.clipFromPage()
      case 'page.paperWeb': {
        const tab = model.activeTabId ? model.getTab(model.activeTabId) : undefined
        const web = tab && arxivHtmlUrl(tab.url)
        if (web) return void this.activeLive()?.wc.loadURL(web).catch(() => {})
        return this.core.pushToast({ id: `paper-${Date.now()}`, kind: 'info', text: 'This works on an arXiv abstract or PDF page', archivedIds: [] })
      }
      case 'page.devtools':
        wc?.openDevTools({ mode: 'detach' })
        return
      case 'page.save':
        if (wc) void this.savePageAs(wc)
        return
      case 'page.viewSource':
        if (wc) this.viewSource(wc)
        return
      case 'nav.stop':
        wc?.stop()
        return
    }
  }

  // ── Peek ──────────────────────────────────────────────────────────────────

  private wireInput(wc: Electron.WebContents): void {
    if (this.inputWired.has(wc)) return
    this.inputWired.add(wc)
    this.deps.shortcuts.attach(wc, { page: true })
    // A video (or any element) going fullscreen: Electron makes the window fullscreen; the page must then fill it,
    // edge to edge, above the sidebar, panel and overlay (it stayed an inset card beside a docked sidebar).
    wc.on('enter-html-full-screen', () => {
      const id = this.views.liveIds().find((x) => this.views.get(x)?.wc === wc)
      if (!id) return
      this.htmlFullscreenTab = id
      this.layout()
    })
    wc.on('leave-html-full-screen', () => {
      if (!this.htmlFullscreenTab) return
      this.htmlFullscreenTab = null
      this.layout()
    })
    wc.on('context-menu', (_e, params) => this.pageContextMenu(wc, params))
    this.trackPointer(wc, () => this.originOf(wc), true)
  }

  /** Window-content origin of a tab or Peek page (its view's bounds), for pointer coordinates. */
  private originOf(wc: Electron.WebContents): { x: number; y: number } | null {
    const pv = this.peek?.view()
    if (pv && pv.webContents === wc) return pv.getBounds()
    for (const id of this.views.liveIds()) {
      const lt = this.views.get(id)
      if (lt && lt.wc === wc) return lt.view.getBounds()
    }
    return null
  }

  /**
   * Edge reveal input: every mouse event a view of this window receives, in window coordinates,
   * straight from the main process (before-mouse-event). No polling and no renderer round trip.
   */
  private trackPointer(wc: Electron.WebContents, origin: () => { x: number; y: number } | null, page = false): void {
    wc.on('before-mouse-event', (_e, m) => {
      if (page && m.type === 'mouseDown') this.onPageMouseDown()
      if (this.testCursor !== undefined || this.win.isDestroyed()) return // tests drive the cursor directly
      if (m.type !== 'mouseMove' && m.type !== 'mouseLeave' && m.type !== 'mouseEnter') return
      const o = origin()
      if (!o) return
      const p = { x: o.x + m.x, y: o.y + m.y }
      if (m.type === 'mouseLeave') this.edges.pointer(null, { leaving: p })
      else this.edges.pointer(p)
    })
  }

  /** Open (or replace) Peek over the opener's page, in the opener's Space partition. */
  openPeek(url: string, openerTabId?: ID): boolean {
    const m = this.core.model
    const opener = m.getTab(openerTabId ?? m.activeTabId ?? '')
    const space = opener ? m.getSpace(opener.spaceId) : undefined
    if (!opener || !space) return false
    if (this.peekCloseTimer) {
      clearTimeout(this.peekCloseTimer)
      this.peekCloseTimer = null
      this.peek.finishClose()
    }
    this.peek.layout(this.contentRect) // so the card starts from its entry pose, not from zero
    return this.peek.open(url, opener.id, space.partition)
  }

  /** Animated close: the card shrinks and the frame fades, then the view is destroyed. */
  closePeek(): void {
    if (!this.peek.isOpen() || this.peekCloseTimer) return
    this.peek.close()
    const ms = this.reduced() ? 0 : closeMs(this.core.settings)
    this.peek.layout(this.contentRect, ms ? this.motion(false) : undefined)
    this.peekCloseTimer = setTimeout(() => {
      this.peekCloseTimer = null
      this.peek.finishClose()
    }, ms + 30)
  }

  /** Immediate close (tab/Space switch, window close). */
  private dropPeek(): void {
    if (this.peekCloseTimer) {
      clearTimeout(this.peekCloseTimer)
      this.peekCloseTimer = null
    }
    this.peek.finishClose()
  }

  /** Model ↔ native: attach/detach the Peek view and open/close the overlay that frames it. */
  private syncPeek(): void {
    if (this.peekSyncing) return this.broadcastState()
    this.peekSyncing = true
    try {
      const v = this.peek.view()
      if (this.peekAttached && this.peekAttached !== v) {
        this.win.contentView.removeChildView(this.peekAttached)
        this.peekAttached = null
      }
      const st = this.peek.state()
      if (st && this.overlayHost.kind !== 'peek') {
        if (this.overlayHost.isOpen) this.finishClose()
        this.openOverlay('peek', 'navigate')
      }
      if (v && this.peekAttached !== v) {
        v.setBorderRadius(this.core.settings.appearance.radius + 4)
        this.peekAttached = v
        this.win.contentView.addChildView(v)
        this.peek.layout(this.contentRect, this.reduced() ? undefined : this.motion(true))
        v.webContents.focus()
      }
      if (!st && this.overlayHost.kind === 'peek') this.finishClose()
      this.broadcastState()
    } finally {
      this.peekSyncing = false
    }
  }

  /** Peek → tab (or split): the same WebContents becomes a tab right after the opener. No reload. */
  private adoptPeek(e: import('./peek/peekHost').PeekExpandEvent): void {
    const m = this.core.model
    if (this.peekAttached === e.view.view) {
      this.win.contentView.removeChildView(this.peekAttached)
      this.peekAttached = null
    }
    const opener = m.getTab(e.openerTabId)
    const space = opener ? m.getSpace(opener.spaceId) : undefined
    if (!opener || !space || space.partition !== e.partition) {
      e.view.destroy()
      return
    }
    const tab = this.openAsSubpage(opener, e.url, false) ?? m.createTab({ spaceId: opener.spaceId, url: e.url, activate: false })
    if (!opener.pinned) this.tryModel(() => m.moveTab(tab.id, { parentId: opener.parentId ?? null, index: opener.order + 1 }))
    if (e.title) m.updateTabMeta(tab.id, { title: e.title, ...(e.faviconUrl ? { faviconUrl: e.faviconUrl } : {}) })
    // Bookkeeping before the view exists, exactly like a lazy restore.
    this.livePartition.set(tab.id, e.partition)
    this.runtime.set(tab.id, { ...IDLE_RUNTIME, live: true })
    this.views.adopt(m.getTab(tab.id)!, e.partition, e.view.view)
    if (e.target === 'split') this.openSplit(opener.id, tab.id, 'right')
    else m.activateTab(tab.id)
  }

  /**
   * Create a tab opened BY `opener` as its subpage (below it, inside its folder). Null when the opener can't hold
   * subpages (snoozed, a Pinned tile's tab, the Inbox): the caller makes a normal tab instead.
   */
  openAsSubpage(opener: Tab, url: string, activate: boolean): Tab | null {
    const m = this.core.model
    if (opener.snoozedUntil !== undefined || opener.favoriteId) return null
    const space = m.getSpace(opener.spaceId)
    if (!space || space.kind === 'inbox') return null
    const parentId = opener.parentId ?? opener.id
    try {
      return m.createTab({ url, parentId, afterId: opener.parentId ? opener.id : undefined, activate })
    } catch (e) {
      if (e instanceof ModelError) return null
      throw e
    }
  }

  /** Save a page to Read Later (right panel) and confirm with a toast. */
  saveReadLater(tabId: ID): void {
    const ok = this.core.saveReadLater(tabId)
    const text = ok ? 'Saved to Read Later' : this.core.isPrivateTab(tabId) ? "Private Spaces aren't saved to Read Later" : "This page can't be saved"
    this.core.pushToast({ id: `read-later-${Date.now()}`, kind: 'info', text, archivedIds: [] })
  }

  windowControl(action: 'minimize' | 'maximize' | 'close'): void {
    if (action === 'minimize') this.win.minimize()
    else if (action === 'close') this.win.close()
    else if (this.win.isMaximized()) this.win.unmaximize()
    else this.win.maximize()
  }

  /** After a GPU process crash: relayout and ask every view for a fresh frame. */
  repaintAll(): void {
    this.layout()
    const wcs = [this.chrome.webContents, this.overlay.webContents, ...this.views.liveIds().flatMap((id) => this.views.get(id)?.wc ?? [])]
    for (const wc of wcs) if (!wc.isDestroyed()) wc.invalidate()
    this.broadcastState()
  }

  // ── extensions (Phase 7): header icon popover, popup card, permission cards ──

  /** Anchors reported by a floating sidebar are relative to the overlay view; make them window coordinates. */
  anchorToWindow(anchor: Rect): Rect {
    if (this.overlayHost.kind !== 'sidebar') return anchor
    const b = this.overlay.getBounds()
    return { ...anchor, x: anchor.x + b.x, y: anchor.y + b.y }
  }

  /**
   * The ⋯ by the address (or ⌥⌘P): the page tools card under it. From the keyboard with no button on screen, it
   * sits at the page's top-left corner.
   */
  openPageTools(anchor?: Rect): void {
    if (this.overlayHost.kind === 'pageTools') return this.closeOverlay()
    // From the floating sidebar: the card opens inside the sidebar's own overlay (one overlay at a time: a separate
    // card would replace the sidebar and close it). The overlay widens to the window while the card is open; the
    // card's data-edge-hold keeps the sidebar revealed.
    if (anchor && this.overlayHost.kind === 'sidebar' && !this.exiting) {
      if (this.sidebarPageTools) return this.closeSidebarPageTools()
      const at = this.anchorToWindow(anchor)
      const strip = this.floatingSidebarRect()
      this.sidebarPageTools = true
      this.send(this.overlay, 'pagetools:inline', { anchor: at, strip })
      this.layout()
      return
    }
    const c = this.contentRect
    const at = anchor ? this.anchorToWindow(anchor) : { x: c.x + 8, y: c.y, width: 0, height: 0 }
    closeExtensionPopup(this.win.id)
    this.openOverlay('pageTools')
    this.send(this.overlay, 'extensions:popupFrame', at) // the anchor for anchored cards
  }

  /** The page tools card is open inside the floating sidebar's overlay (see openPageTools). */
  sidebarPageTools = false
  closeSidebarPageTools(): void {
    if (!this.sidebarPageTools) return
    this.sidebarPageTools = false
    this.send(this.overlay, 'pagetools:inline', null)
    this.layout()
  }
  /** The card closes (Esc, click-away, an action): inline in the sidebar, or its own overlay. */
  closePageTools(): void {
    if (this.sidebarPageTools) return this.closeSidebarPageTools()
    if (this.overlayHost.kind === 'pageTools') this.closeOverlay()
  }

  /** The active page's zoom as a percentage (page tools card). */
  zoomPercent(): number {
    const wc = this.activeLive()?.wc
    return wc && !wc.isDestroyed() ? Math.round(wc.getZoomFactor() * 100) : 100
  }

  /**
   * Translate the page into your first macOS language through Google Translate's web view, or back to the original
   * when it is already translated. Pages Google can't fetch (local, private network) get a short explanation.
   */
  translateActive(): void {
    const t = this.activeTab()
    if (!t) return
    if (isTranslatedUrl(t.url)) return this.navigate(originalUrl(t.url), { tabId: t.id })
    const target = translatedUrl(t.url, systemLanguages()[0] ?? 'en')
    if (!target) {
      this.core.pushToast({ id: 'translate', kind: 'info', text: "This page can't be translated: Google Translate only reaches public web pages", archivedIds: [] })
      return
    }
    this.navigate(target, { tabId: t.id })
  }

  /** The sidebar header icon: a popover under it listing this profile's extensions. */
  openExtensionsMenu(anchor: Rect): void {
    if (this.overlayHost.kind === 'extensions') return this.closeOverlay()
    const at = this.anchorToWindow(anchor)
    closeExtensionPopup(this.win.id)
    this.openOverlay('extensions')
    this.send(this.overlay, 'extensions:popupFrame', at)
  }

  pushExtensionsUpdate(update: ExtensionsUpdate): void {
    if (this.win.isDestroyed()) return
    this.send(this.chrome, 'extensions:update', update)
    this.send(this.overlay, 'extensions:update', update)
    for (const id of this.views.liveIds()) {
      const lt = this.views.get(id)
      if (lt?.internal && !lt.wc.isDestroyed()) lt.wc.send('extensions:update', update)
    }
  }

  private denyExtensionPrompt(requestId: string): void {
    try {
      extensionsApi().respondPermission(requestId, false)
    } catch {
      // no extensions service: nothing is waiting
    }
  }

  /** Show the oldest pending permission card when the overlay layer is free (a popover or toast steps aside). */
  private syncExtensionPermission(): void {
    const cur = this.extPrompts[0] ?? null
    const k = this.overlayHost.kind
    if (cur && (k === null || k === 'toast' || k === 'extensions' || k === 'extensionPermission')) {
      if (k !== 'extensionPermission') this.openOverlay('extensionPermission')
      this.send(this.overlay, 'extensions:permissionPrompt', cur)
    } else if (!cur && k === 'extensionPermission') {
      this.send(this.overlay, 'extensions:permissionPrompt', null)
      this.finishClose()
    }
  }

  /** The card was answered (or withdrawn): drop it and show the next, if any. */
  dismissExtensionPermission(requestId: string): void {
    this.extPrompts = this.extPrompts.filter((p) => p.requestId !== requestId)
    this.syncExtensionPermission()
  }

  /** UI renderers: chrome, overlay, and Lumen's internal pages (lumen://settings) in this window. */
  isUiSender(sender: Electron.WebContents): boolean {
    if (sender === this.chrome.webContents || sender === this.overlay.webContents) return true
    for (const id of this.views.liveIds()) {
      const lt = this.views.get(id)
      if (lt?.internal && lt.wc === sender) return true
    }
    return false
  }
}

/** The LUMEN_EDGE_TRACE sink: buffered, flushed once a second, one JSON object per line. */
function createEdgeTrace(): ((e: Record<string, unknown>) => void) | null {
  if (!process.env.LUMEN_EDGE_TRACE) return null
  const file = join(app.getPath('userData'), 'edge-trace.log')
  let buf: string[] = []
  let last = ''
  setInterval(() => {
    if (!buf.length) return
    const out = buf.join('')
    buf = []
    try {
      if (existsSync(file) && statSync(file).size > 8 * 1024 * 1024) renameSync(file, file + '.1')
      appendFileSync(file, out)
    } catch {
      // diagnostics only
    }
  }, 1000).unref()
  // Diagnostics must never break what they observe: an unserialisable field (a Node timer is circular) once threw
  // inside onEdgesChanged and aborted the re-reveal during a close slide.
  return (e) => {
    try {
      const line = JSON.stringify(e)
      if (line === last && e.ev === 'poll') return // an idle poll repeats itself
      last = line
      buf.push(JSON.stringify({ t: Date.now(), ...e }) + '\n')
    } catch {
      // diagnostics only
    }
  }
}
