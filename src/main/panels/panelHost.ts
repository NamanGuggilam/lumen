import { unreadFromTitle } from '../../shared/favorites'
import type { View } from 'electron'
import type { Rect } from '../../shared/ipc'
import type { ID, MusicPreset, NowPlaying, PanelDef } from '../../shared/model'
import {
  MUSIC_PANEL_TITLE,
  musicPanelTitle,
  reconcileMusicPanels,
  PANEL_PAYLOAD_SCHEMAS,
  normalizePanelUrl,
  musicUrl,
  panelSizeOf,
  type MediaAction,
  type PanelSize,
  type PanelForm,
  type PanelInvokeChannel,
  type PanelUiState,
  type PillAction,
} from '../../shared/panels'
import { HISTORY_PANEL_ID, HISTORY_PANEL_TITLE, type PanelHistoryItem } from '../../shared/panels'
import { READ_LATER_PANEL_ID, READ_LATER_PANEL_TITLE, type ReadLaterItem } from '../../shared/readLater'
import { CLAUDE_PANEL_ID, CLAUDE_PANEL_TITLE, NOTES_PANEL_ID, NOTES_PANEL_TITLE, type NotesUiState } from '../../shared/notes'
import type { MediaTarget } from '../media/nextTrack'
import { controlMedia } from '../media/nextTrack'

/** How many removed panels Undo can bring back. */
const REMOVED_KEEP = 5

export interface PanelStore {
  load(): PanelDef[] | null
  save(defs: PanelDef[]): void
}

/** Optional native bounds animation (Electron View.setBounds `animate`). */
export type BoundsAnim = { animate?: { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' } }

/** One panel's web view. A WebContentsView in prod, a fake in tests. */
export interface PanelViewHandle {
  readonly view: View
  readonly webContentsId: number
  setBounds(r: Rect, opts?: BoundsAnim): void
  setVisible(v: boolean): void
  setBorderRadius?(r: number): void
  loadURL(url: string): void
  /** Reload the page (`hard`: bypass the cache). */
  reload(hard?: boolean): void
  back?(): void
  forward?(): void
  getURL(): string
  /** Page title as the view currently reports it. */
  getTitle(): string
  target: MediaTarget
  destroy(): void
  /** Force fresh frames (hide/show + invalidate, bounds re-applied). Used when a shown view turned out not to draw. */
  repaint?(): void
  /** What the native view reports: is it visible, and where (window coordinates). */
  probe?(): { visible: boolean; bounds: Rect }
  /** Resolves true once the page produced an animation frame, false if none came within `ms`. */
  paints?(ms: number): Promise<boolean>
}

export interface PanelViewCallbacks {
  onTitle(title: string): void
  onFavicon(url: string): void
}

/** The panel's own UI view (switcher strip + pill). */
export interface FrameHandle {
  readonly view: View
  readonly webContentsId: number
  setBounds(r: Rect, opts?: BoundsAnim): void
  setVisible(v: boolean): void
  setBorderRadius?(r: number): void
  send(state: PanelUiState): void
  /** `onClose` runs when the native menu is dismissed (with or without a choice). */
  popupMenu(items: PanelMenuItem[], onClose?: () => void): void
  repaint?(): void
  probe?(): { visible: boolean; bounds: Rect }
  paints?(ms: number): Promise<boolean>
}

export interface PanelMenuItem {
  label: string
  enabled?: boolean
  separator?: boolean
  run?: () => void
}

export interface PanelSettings {
  musicServices: MusicPreset[]
  musicCustomUrl: string
}

export interface PanelHostOptions {
  store: PanelStore
  createView(def: PanelDef, cb: PanelViewCallbacks): PanelViewHandle
  createFrame(): FrameHandle
  getSettings(): PanelSettings
  /** Zen is on and this site rests: it does not open (the window says so). */
  zenBlocks?(url: string): boolean
  onZenRest?(def: PanelDef): void
  /** The user removed a music panel / re-added music in the strip: persist the new service list to settings. */
  setMusicServices?(services: MusicPreset[]): void
  platform?: string
  uid?: () => string
  /** Panel list / active panel changed (feed BrowserSnapshot.panels / activePanelId). */
  onChange?: () => void
  /**
   * The strip needs the floating panel to stay open: its add/rename form is open ('form') or its right-click menu is
   * up ('menu'; a native menu swallows pointer events, so the edge would otherwise see the cursor as gone).
   */
  onHold?: (reason: 'form' | 'menu', on: boolean) => void
  /** Opt-in diagnostics (LUMEN_EDGE_TRACE). */
  trace?: (entry: Record<string, unknown>) => void
  /** Resize handle: a width was requested (clamp, persist to settings.rightPanel.width, relayout). */
  onResize?: (width: number) => void
  /** Pill click: reveal the panel (source.kind 'panel': already selected) or jump to the tab. */
  onReveal?: (source: NowPlaying['source']) => void
  /** Play/pause/next for a *tab* source (panel sources are handled here). */
  onControlTab?: (tabId: ID, action: MediaAction) => void
  getNowPlaying?: () => NowPlaying | null
  /** The size the active panel is SHOWN at (may be Mini while an expansion is dismissed). */
  shownSize?: () => PanelSize
  /** A panel's remembered size changed (relayout with animation). */
  onSizeChange?: (id: ID, size: PanelSize) => void
  /** "Open as tab" from the panel menu: open this URL in a new tab in the current Space. */
  onOpenAsTab?: (url: string) => void
  /** A site was opened beside the rail, or closed back to the rail: the frame needs a new size. */
  onOpenChange?: (open: boolean) => void
  /** Which window edge the panel is on (default right). */
  side?: () => 'left' | 'right'
  /** "Camera and microphone" from the panel menu: show the permission card for this panel's site. */
  onSitePermissions?: (id: ID) => void
  /** The Read Later list and its actions (the built-in Read Later panel). */
  /** History tool: recent pages (empty query) or matches; opening one. Absent = no History icon. */
  getHistory?: (query: string) => PanelHistoryItem[]
  onHistoryOpen?: (url: string) => void
  getReadLater?: () => ReadLaterItem[]
  onReadLaterOpen?: (id: ID) => void
  onReadLaterRemove?: (id: ID) => void
  /** A site was removed from the strip (offer Undo: restore(id)). */
  onRemoved?: (def: PanelDef) => void
  /** The built-in Notes panel (present when given) and its actions. */
  getNotes?: () => NotesUiState
  onNoteSave?: (key: string, text: string) => void
  onNoteOpen?: (key: string) => void
  onNoteDelete?: (key: string) => void
  /** My notes (Notes → My notes). */
  onNotesView?: (view: 'page' | 'mine') => void
  onMyNoteNew?: () => void
  onMyNoteOpen?: (id: string | null) => void
  onMyNoteSave?: (id: string, text: string) => void
  onMyNoteDelete?: (id: string) => void
  onMyNotesQuery?: (query: string) => void
  /** Adds the built-in Claude web panel (claude.ai, Personal profile); tests pass a local URL. */
  claudePanel?: { url: string }
  onClaudeSendPage?: () => void
}

const FRAME_HIDDEN: Rect = { x: 0, y: 0, width: 0, height: 0 }

export class PanelHost {
  private defs: PanelDef[]
  private active: ID | null
  private readonly views = new Map<ID, PanelViewHandle>()
  private readonly autoTitle = new Set<ID>()
  private frame: FrameHandle | null = null
  /**
   * The Now Playing pill gets its own small frame view, never animated. Reusing the panel frame failed: after the
   * native slide-out animation, moving that view into the pill spot left it unpainted (blank pill on macOS).
   */
  private pillView: FrameHandle | null = null
  /** Animation for the layout() call in progress (cleared after it). */
  private anim: BoundsAnim | undefined

  /** webContents id of the frame renderer (for IPC sender checks); null until first shown. */
  frameWebContentsId(): number | null {
    return this.frame?.webContentsId ?? null
  }
  /** webContents ids of the panel's own renderers (frame + pill), for state mirroring. */
  frameWebContentsIds(): number[] {
    return [this.frame?.webContentsId, this.pillView?.webContentsId].filter((x): x is number => typeof x === 'number')
  }
  /** Both of this panel's own renderers (frame + pill) may use panel IPC. */
  ownsFrameWebContents(id: number): boolean {
    return this.frame?.webContentsId === id || this.pillView?.webContentsId === id
  }
  private parent: { addChildView(v: View, i?: number): void } | null = null
  private insertIndex: number | undefined
  private form: PanelForm = null
  /** A site (or the add form) is open beside the icon rail. Hover shows the rail alone; picking an icon opens. */
  private open = false
  /** The add/rename form is what opened the panel (cancelling it returns to the bare rail). */
  private formOpenedPanel = false
  private mode: PanelUiState['mode'] = 'frame'
  private visible = false
  private webRect: Rect = FRAME_HIDDEN
  private nowPlaying: NowPlaying | null = null
  private readonly uid: () => string
  private readonly platform: string

  constructor(private readonly o: PanelHostOptions) {
    this.uid = o.uid ?? (() => crypto.randomUUID())
    this.platform = o.platform ?? process.platform
    const loaded = o.store.load()
    const fresh = loaded === null
    this.defs = fresh ? [] : [...loaded].sort((a, b) => a.order - b.order)
    // A saved list without any music panel means music was removed on purpose (removal also clears the
    // service list now; this catches lists saved before music became multi-service).
    if (!fresh && !this.defs.some((d) => d.kind === 'music') && this.o.getSettings().musicServices.length) this.o.setMusicServices?.([])
    // One Music panel per chosen service (old single Music panels get a service assigned).
    this.reconcileMusic(fresh || this.defs.some((d) => d.kind === 'music') ? undefined : [])
    if (fresh) this.persist()
    if (o.claudePanel && !this.defs.some((d) => d.id === CLAUDE_PANEL_ID))
      this.defs.push({ id: CLAUDE_PANEL_ID, title: CLAUDE_PANEL_TITLE, url: o.claudePanel.url, order: this.defs.length, kind: 'web', builtin: true })
    this.active = this.defs[0]?.id ?? null
  }

  // ── read ──────────────────────────────────────────────────────────────
  list(): PanelDef[] {
    return this.defs.map((d) => ({ ...d }))
  }
  get activeId(): ID | null {
    return this.active
  }
  /** True while a site (or the add form) is open beside the rail; false when only the rail shows. */
  get isOpen(): boolean {
    return this.open
  }
  private setOpen(open: boolean): void {
    if (open === this.open) return
    this.open = open
    this.o.onOpenChange?.(open)
  }
  /** Close the open site: back to the rail alone. `quiet` (the panel just hid) skips the layout callback. */
  close(quiet = false): void {
    if (this.form) {
      this.form = null
      this.o.onHold?.('form', false)
    }
    if (!this.open) return
    this.open = false
    this.applyVisibility()
    this.pushState()
    if (!quiet) this.o.onOpenChange?.(false)
  }
  has(id: ID): boolean {
    return this.defs.some((d) => d.id === id) || (id === HISTORY_PANEL_ID && !!this.o.getHistory) || (id === READ_LATER_PANEL_ID && this.hasReadLater) || (id === NOTES_PANEL_ID && !!this.o.getNotes)
  }
  private notesDef(): PanelDef {
    return { id: NOTES_PANEL_ID, title: NOTES_PANEL_TITLE, url: '', order: this.defs.length, kind: 'notes' }
  }
  /** The web view's webContents id of a panel that has been shown (Claude panel: send the page). */
  webContentsIdOf(id: ID): number | null {
    return this.views.get(id)?.webContentsId ?? null
  }
  /** The built-in Read Later panel: always last in the strip, never saved with the user's panels. */
  private get hasReadLater(): boolean {
    return !!this.o.getReadLater
  }
  private historyQuery = ''
  private historyDef(): PanelDef {
    return { id: HISTORY_PANEL_ID, title: HISTORY_PANEL_TITLE, url: '', order: this.defs.length + 2, kind: 'history' }
  }
  private readLaterDef(): PanelDef {
    return { id: READ_LATER_PANEL_ID, title: READ_LATER_PANEL_TITLE, url: '', order: this.defs.length, kind: 'readLater' }
  }

  uiState(): PanelUiState {
    return {
      mode: this.mode,
      open: this.open,
      badges: Object.fromEntries(this.badges),
      side: this.o.side?.() ?? 'right',
      panels: [...this.list(), ...(this.o.getNotes ? [this.notesDef()] : []), ...(this.hasReadLater ? [this.readLaterDef()] : []), ...(this.o.getHistory ? [this.historyDef()] : [])],
      // Read only while the History tool is showing (it is a database query).
      history: this.active === HISTORY_PANEL_ID && this.open ? (this.o.getHistory?.(this.historyQuery) ?? []) : [],
      historyQuery: this.historyQuery,
      activeId: this.active,
      form: this.form,
      canAddMusic: !this.defs.some((d) => d.kind === 'music'), // all music panels removed: offer them back
      nowPlaying: this.nowPlaying,
      activeSize: this.o.shownSize?.() ?? this.activeSize(),
      readLater: this.o.getReadLater?.() ?? [],
      notes: this.o.getNotes?.() ?? null,
    }
  }

  /** Remembered size of the active panel. */
  activeSize(): PanelSize {
    return panelSizeOf(this.defs.find((d) => d.id === this.active))
  }

  /** Remember a size for a panel (default: the active one). */
  setSize(size: PanelSize, id: ID | null = this.active): void {
    const d = this.defs.find((x) => x.id === id)
    if (!d) return
    const changed = panelSizeOf(d) !== size
    d.size = size
    this.persist()
    this.pushState()
    if (changed) this.o.onSizeChange?.(d.id, size)
  }

  /** The Read Later list changed: show it. */
  readLaterChanged(): void {
    this.pushState()
  }

  /** The current page or its note changed: redraw the Notes panel (only when it is showing). */
  notesChanged(): void {
    if (this.active === NOTES_PANEL_ID) this.pushState()
  }

  /** Show the Notes panel (e.g. ⇧⌘E New Note). */
  selectNotes(): void {
    this.select(NOTES_PANEL_ID)
  }

  /** Select the Read Later panel (e.g. after saving a page from the keyboard). */
  selectReadLater(): void {
    this.select(READ_LATER_PANEL_ID)
  }

  /** Re-send UI state (e.g. the shown size changed without the remembered size changing). */
  refresh(): void {
    this.pushState()
  }

  // ── CRUD ──────────────────────────────────────────────────────────────
  add(url: string, title?: string): PanelDef | null {
    const norm = normalizePanelUrl(url)
    if (!norm) return null
    const host = new URL(norm).hostname.replace(/^www\./, '')
    const given = title?.trim()
    const def: PanelDef = { id: this.uid(), title: given || host, url: norm, order: this.defs.length, kind: 'web' }
    if (!given) this.autoTitle.add(def.id)
    // Your panels go before the built-in ones (Claude), at the end of your own list.
    const at = this.defs.findIndex((d) => d.builtin)
    if (at < 0) this.defs.push(def)
    else {
      this.defs.splice(at, 0, def)
      this.defs.forEach((d, i) => (d.order = i))
    }
    this.select(def.id)
    this.afterChange()
    return { ...def }
  }

  /** An extension's side panel (chrome.sidePanel.open): shown in the right panel, in the extension's session, never saved. */
  addTransient(url: string, title: string, partition: string): PanelDef {
    const existing = this.defs.find((d) => d.partition === partition && d.url === url)
    if (existing) {
      this.select(existing.id)
      return { ...existing }
    }
    const def: PanelDef = { id: this.uid(), title, url, order: this.defs.length, kind: 'web', partition }
    this.defs.push(def)
    this.select(def.id)
    this.afterChange()
    return { ...def }
  }

  /** Bring music back after every music panel was removed (the chosen services, or Spotify). */
  addMusic(): PanelDef {
    const existing = this.defs.find((d) => d.kind === 'music')
    if (existing) return { ...existing }
    const chosen = this.o.getSettings().musicServices
    const services: MusicPreset[] = chosen.length ? chosen : ['spotify']
    this.o.setMusicServices?.(services)
    this.reconcileMusic(services)
    const def = this.defs.find((d) => d.kind === 'music')!
    this.select(def.id)
    this.afterChange()
    return { ...def }
  }

  rename(id: ID, title: string): void {
    const d = this.defs.find((x) => x.id === id)
    const t = title.trim()
    if (!d || !t) return
    d.title = t
    this.autoTitle.delete(id)
    if (this.form?.kind === 'rename' && this.form.id === id) this.form = null
    this.afterChange()
    this.applyVisibility()
  }

  /** Recently removed panels (newest last), for the toast's Undo. Only the definition is kept, not the page. */
  private removed: { def: PanelDef; index: number }[] = []

  remove(id: ID): void {
    const i = this.defs.findIndex((d) => d.id === id)
    if (i < 0) return
    const [gone] = this.defs.splice(i, 1)
    if (gone) {
      this.removed = [...this.removed.filter((r) => r.def.id !== id), { def: { ...gone }, index: i }].slice(-REMOVED_KEEP)
      this.o.onRemoved?.(gone)
    }
    // Removing a music panel turns its service off, so settings and the strip never disagree.
    if (gone?.kind === 'music' && gone.service) {
      const left = this.o.getSettings().musicServices.filter((s) => s !== gone.service)
      this.o.setMusicServices?.(left)
    }
    this.autoTitle.delete(id)
    if (this.nowPlaying?.source.kind === 'panel' && this.nowPlaying.source.id === id) this.nowPlaying = null
    this.badges.delete(id)
    const v = this.views.get(id)
    if (v) {
      v.destroy()
      this.views.delete(id)
    }
    if (this.form?.kind === 'rename' && this.form.id === id) this.form = null
    if (this.active === id) this.active = (this.defs[i] ?? this.defs[i - 1])?.id ?? null
    this.renumber()
    this.afterChange()
    this.applyVisibility()
  }

  /** Undo a remove: the panel returns where it was, and is selected. */
  restore(id: ID): void {
    const r = this.removed.find((x) => x.def.id === id)
    if (!r || this.defs.some((d) => d.id === id)) return
    this.removed = this.removed.filter((x) => x !== r)
    this.defs.splice(Math.min(r.index, this.defs.length), 0, r.def)
    if (r.def.kind === 'music' && r.def.service) {
      const on = this.o.getSettings().musicServices
      if (!on.includes(r.def.service)) this.o.setMusicServices?.([...on, r.def.service])
    }
    this.active = id
    this.renumber()
    this.afterChange()
    this.applyVisibility()
  }

  reorder(ids: ID[]): void {
    const byId = new Map(this.defs.map((d) => [d.id, d]))
    const next: PanelDef[] = []
    for (const id of ids) {
      const d = byId.get(id)
      if (d) {
        next.push(d)
        byId.delete(id)
      }
    }
    next.push(...byId.values()) // anything not mentioned keeps its relative order at the end
    this.defs = next
    this.renumber()
    this.afterChange()
  }

  move(id: ID, delta: -1 | 1): void {
    const ids = this.defs.map((d) => d.id)
    const i = ids.indexOf(id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    this.reorder(ids)
  }

  select(id: ID): void {
    if (!this.has(id)) return
    const resting = this.defs.find((d) => d.id === id)
    if (resting && this.o.zenBlocks?.(resting.url)) return void this.o.onZenRest?.(resting)
    this.o.trace?.({ ev: 'panel-select', id, visible: this.visible, mode: this.mode, form: this.form?.kind ?? null, live: this.views.has(id) })
    // Picking a site leaves the add/rename form: otherwise the strip highlights the site while the form covers it.
    if (this.form) {
      this.form = null
      this.o.onHold?.('form', false)
    }
    this.active = id
    this.formOpenedPanel = false
    this.setOpen(true)
    this.afterChange()
    this.applyVisibility()
  }

  /** settings.panels changed: add/remove music panels for the chosen services, and follow a new custom URL. */
  syncSettings(): void {
    if (this.reconcileMusic()) {
      this.persist()
      this.o.onChange?.()
      this.pushState()
      this.applyVisibility()
    }
  }

  // ── now playing ───────────────────────────────────────────────────────
  setNowPlaying(np: NowPlaying | null): void {
    // A panel site that stopped reporting (paused with no Media Session, like a plain player) stays in the rail as
    // "paused" while its page is alive, so Play is one click away. Something else playing replaces it.
    const last = this.nowPlaying
    if (!np && last && last.source.kind === 'panel' && this.views.has(last.source.id)) this.nowPlaying = { ...last, playbackState: 'paused' }
    else this.nowPlaying = np
    this.pushState()
  }

  /** Map a webContents id (from the media IPC) to a panel. */
  panelIdForWebContents(wcId: number): ID | null {
    for (const [id, v] of this.views) if (v.webContentsId === wcId) return id
    return null
  }
  panelTitle(id: ID): string {
    return this.defs.find((d) => d.id === id)?.title ?? ''
  }

  /** Reload a panel's page (the active one by default). Panels without a page (Notes, Read Later) ignore it. */
  reload(id: ID | null = this.active, hard = false): boolean {
    const v = id ? this.views.get(id) : undefined
    if (!v) return false
    v.reload(hard)
    return true
  }

  /** Load a site out of sight, without opening the panel (Zen starts the music this way). */
  warm(id: ID): boolean {
    const d = this.defs.find((x) => x.id === id)
    if (!d) return false
    if (!this.views.get(id)) {
      const v = this.o.createView(d, {
        onTitle: (t) => this.onTitle(d.id, t),
        onFavicon: (u) => this.onFavicon(d.id, u),
      })
      this.views.set(d.id, v)
      v.setBorderRadius?.(this.radius)
      this.addToParent(v.view, true)
      v.setVisible(false)
      v.loadURL(d.url)
    }
    return true
  }
  control(id: ID, action: MediaAction): void {
    const v = this.views.get(id)
    if (v) controlMedia(v.target, action, this.platform)
  }

  // ── layout (integrator supplies all geometry) ─────────────────────────
  attach(parent: { addChildView(v: View, i?: number): void }, insertIndex?: number): void {
    this.parent = parent
    this.insertIndex = insertIndex
    this.ensureFrame()
    for (const v of this.views.values()) this.addToParent(v.view, true)
  }

  /** Full panel: `frame` hosts the strip, `web` is where the active page goes. */
  /** `animate`: slide the frame + active web view to these rects with a native bounds animation. */
  layout(l: { frame: Rect; web: Rect; visible: boolean; animate?: BoundsAnim['animate'] }): void {
    this.mode = 'frame'
    this.pillView?.setVisible(false)
    this.visible = l.visible
    this.webRect = l.web
    this.anim = l.animate ? { animate: l.animate } : undefined
    const f = this.ensureFrame()
    f.setBounds(l.frame, this.anim)
    f.setVisible(l.visible)
    this.applyVisibility()
    this.anim = undefined
    this.pushState()
  }

  /** One frame of a stepped slide: move the frame and the active page only (no state push, no visibility churn). */
  slideTo(frame: Rect, web: Rect): void {
    if (this.mode !== 'frame') return
    this.webRect = web
    this.frame?.setBounds(frame)
    const v = this.active ? this.views.get(this.active) : undefined
    if (v && this.visible && this.open && this.form === null) v.setBounds(web)
  }

  /** Right panel hidden: the frame view shrinks to the pill (or hides). Web views keep running. */
  layoutPill(l: { frame: Rect; visible: boolean }): void {
    this.mode = 'pill'
    this.visible = false
    this.frame?.setVisible(false)
    const p = this.ensurePill()
    p.setBounds(l.frame)
    p.setVisible(l.visible)
    this.applyVisibility()
    this.pushState()
  }

  /** Rounded corners for the floating panel card (0 when docked). Frame gets all four; web view the bottom two visually via the frame. */
  setCornerRadius(radius: number): void {
    if (radius === this.radius) return
    this.radius = radius
    this.frame?.setBorderRadius?.(radius)
    for (const v of this.views.values()) v.setBorderRadius?.(radius)
  }
  private radius = 0

  /** Never destroys anything; hides everything (music keeps playing). */
  setVisible(visible: boolean): void {
    this.visible = visible && this.mode === 'frame'
    this.frame?.setVisible(visible && this.mode === 'frame')
    this.pillView?.setVisible(visible && this.mode === 'pill')
    this.applyVisibility()
  }

  focusActive(): void {
    // focus is requested through the view's webContents by the integrator if needed
  }

  // ── frame renderer requests (validated) ───────────────────────────────
  handleInvoke(channel: PanelInvokeChannel, raw: unknown, sender?: number): unknown {
    const schema = PANEL_PAYLOAD_SCHEMAS[channel]
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return undefined
    const p = parsed.data as never
    switch (channel) {
      case 'panel:state':
        return sender !== undefined && sender === this.pillView?.webContentsId ? { ...this.uiState(), mode: 'pill' } : this.uiState()
      case 'panel:select': {
        // The rail: clicking the open site's icon closes it; any other icon opens that site.
        const sid = (p as { id: ID }).id
        return sid === this.active && this.open && !this.form ? this.close() : this.select(sid)
      }
      case 'panel:close':
        return this.close()
      case 'panel:nav': {
        const v = this.active ? this.views.get(this.active) : undefined
        const def = this.defs.find((d) => d.id === this.active)
        const a = (p as { action: 'back' | 'forward' | 'home' }).action
        if (!v || !def) return
        if (a === 'back') v.back?.()
        else if (a === 'forward') v.forward?.()
        else v.loadURL(def.url)
        return
      }
      case 'panel:add': {
        const a = p as { url: string; title?: string }
        if (this.add(a.url, a.title)) this.closeForm()
        return
      }
      case 'panel:addMusic':
        this.addMusic()
        return this.closeForm()
      case 'panel:rename': {
        const a = p as { id: ID; title: string }
        return this.rename(a.id, a.title)
      }
      case 'panel:remove':
        return this.remove((p as { id: ID }).id)
      case 'panel:reorder':
        return this.reorder((p as { ids: ID[] }).ids)
      case 'panel:openForm':
        return this.openForm({ kind: 'add' })
      case 'panel:closeForm':
        return this.closeForm()
      case 'panel:contextMenu':
        if (!this.frame) return
        this.o.onHold?.('menu', true)
        return this.frame.popupMenu(this.contextMenu((p as { id: ID }).id), () => this.o.onHold?.('menu', false))
      case 'panel:resize':
        return this.o.onResize?.((p as { width: number }).width)
      case 'panel:pill':
        return this.pill((p as { action: PillAction }).action)
      case 'panel:setSize':
        return this.setSize((p as { size: PanelSize }).size)
      case 'panel:reload':
        return void this.reload((p as { id: ID }).id)
      case 'panel:historyQuery':
        this.historyQuery = (p as { query: string }).query
        return this.pushState()
      case 'panel:historyOpen':
        return this.o.onHistoryOpen?.((p as { url: string }).url)
      case 'panel:readLaterOpen':
        return this.o.onReadLaterOpen?.((p as { id: ID }).id)
      case 'panel:readLaterRemove':
        return this.o.onReadLaterRemove?.((p as { id: ID }).id)
      case 'panel:noteSave': {
        const a = p as { key: string; text: string }
        return this.o.onNoteSave?.(a.key, a.text)
      }
      case 'panel:noteOpen':
        return this.o.onNoteOpen?.((p as { key: string }).key)
      case 'panel:noteDelete':
        return this.o.onNoteDelete?.((p as { key: string }).key)
      case 'panel:claudeSendPage':
        return this.o.onClaudeSendPage?.()
      case 'panel:notesView':
        return this.o.onNotesView?.((p as { view: 'page' | 'mine' }).view)
      case 'panel:myNoteNew':
        return this.o.onMyNoteNew?.()
      case 'panel:myNoteOpen':
        return this.o.onMyNoteOpen?.((p as { id: string | null }).id)
      case 'panel:myNoteSave': {
        const a = p as { id: string; text: string }
        return this.o.onMyNoteSave?.(a.id, a.text)
      }
      case 'panel:myNoteDelete':
        return this.o.onMyNoteDelete?.((p as { id: string }).id)
      case 'panel:myNotesQuery':
        return this.o.onMyNotesQuery?.((p as { query: string }).query)
    }
  }

  /** Items for the strip's right-click menu (Rename / Remove / Move up / Move down). */
  contextMenu(id: ID): PanelMenuItem[] {
    const i = this.defs.findIndex((d) => d.id === id)
    if (i < 0) return []
    const def = this.defs[i]!
    const reload: PanelMenuItem[] = this.views.has(id) ? [{ label: 'Reload', run: () => void this.reload(id) }] : []
    const openAsTab: PanelMenuItem = { label: 'Open as tab', run: () => this.o.onOpenAsTab?.(this.views.get(id)?.getURL() || def.url) }
    // Only for the site on screen: the card is drawn over the panel's page.
    const media: PanelMenuItem[] =
      this.o.onSitePermissions && this.views.has(id) && id === this.active ? [{ label: 'Camera and microphone…', run: () => this.o.onSitePermissions?.(id) }] : []
    if (def.builtin) return [...reload, openAsTab, ...media]
    return [
      ...reload,
      openAsTab,
      ...media,
      { label: '', separator: true },
      { label: 'Rename', run: () => this.openForm({ kind: 'rename', id }) },
      { label: 'Remove', run: () => this.remove(id) },
      { label: '', separator: true },
      { label: 'Move up', enabled: i > 0, run: () => this.move(id, -1) },
      { label: 'Move down', enabled: i < this.defs.length - 1, run: () => this.move(id, 1) },
    ]
  }

  private pill(action: PillAction): void {
    const np = this.o.getNowPlaying?.() ?? this.nowPlaying
    if (!np) return
    if (action === 'reveal') {
      if (np.source.kind === 'panel') this.select(np.source.id)
      this.o.onReveal?.(np.source)
      return
    }
    const a: MediaAction = action === 'next' || action === 'previous' ? action : np.playbackState === 'playing' ? 'pause' : 'play'
    if (np.source.kind === 'panel') this.control(np.source.id, a)
    else this.o.onControlTab?.(np.source.id, a)
  }

  private openForm(form: Exclude<PanelForm, null>): void {
    this.form = form
    this.formOpenedPanel = !this.open
    this.setOpen(true) // the form needs the panel's width
    this.o.onHold?.('form', true)
    this.applyVisibility()
    this.pushState()
  }
  /** Close the add/rename form (also called when the user clicks the page beside the panel). */
  closeForm(): void {
    if (!this.form) return
    this.form = null
    this.o.onHold?.('form', false)
    // A form opened from the bare rail and then cancelled: back to the rail (nothing was showing before it).
    if (this.formOpenedPanel) this.setOpen(false)
    this.formOpenedPanel = false
    this.applyVisibility()
    this.pushState()
  }

  /**
   * What should be on screen right now, for the window's "did the panel really draw" check: the strip frame, and the
   * active page when one is expected (frame mode, no form, a panel with a page).
   */
  shown(): { visible: boolean; frame: FrameHandle | null; page: PanelViewHandle | null; webRect: Rect } {
    const on = this.visible && this.mode === 'frame'
    const page = on && this.open && this.form === null && this.active ? (this.views.get(this.active) ?? null) : null
    return { visible: on, frame: on ? this.frame : null, page, webRect: this.webRect }
  }

  /** Re-assert the shown views (visibility, bounds, a forced repaint). Never creates or destroys anything. */
  heal(): void {
    const s = this.shown()
    if (!s.visible) return
    s.frame?.setVisible(true)
    s.frame?.repaint?.()
    if (s.page) {
      s.page.setVisible(true)
      s.page.repaint?.()
    }
    this.pushState()
  }

  // ── internals ─────────────────────────────────────────────────────────
  private makeMusic(service: MusicPreset): PanelDef {
    const s = this.o.getSettings()
    return { id: this.uid(), title: musicPanelTitle(service, s.musicCustomUrl), url: musicUrl(service, s.musicCustomUrl), order: 0, kind: 'music', service }
  }

  /**
   * Music panels follow settings.panels.musicServices: one per service, URLs kept current (custom URL).
   * Destroys views of panels that went away. Returns true if anything changed.
   */
  private reconcileMusic(services: MusicPreset[] = this.o.getSettings().musicServices): boolean {
    const s = this.o.getSettings()
    const before = JSON.stringify(this.defs)
    const next = reconcileMusicPanels(this.defs, services, (svc) => this.makeMusic(svc))
    for (const d of next) {
      if (d.kind !== 'music' || !d.service) continue
      const url = musicUrl(d.service, s.musicCustomUrl)
      if (d.url !== url) {
        d.url = url
        this.views.get(d.id)?.loadURL(url)
      }
    }
    const keep = new Set(next.map((d) => d.id))
    for (const d of this.defs) {
      if (keep.has(d.id)) continue
      this.views.get(d.id)?.destroy()
      this.views.delete(d.id)
      this.autoTitle.delete(d.id)
    }
    this.defs = next
    if (this.active && !keep.has(this.active)) this.active = this.defs[0]?.id ?? null
    if (!this.active) this.active = this.defs[0]?.id ?? null
    return JSON.stringify(this.defs) !== before
  }

  private renumber(): void {
    this.defs.forEach((d, i) => (d.order = i))
  }
  private persist(): void {
    this.o.store.save(this.list().filter((d) => !d.partition && !d.builtin))
  }
  private afterChange(): void {
    this.persist()
    this.o.onChange?.()
    this.pushState()
  }
  private pushState(): void {
    const st = this.uiState()
    this.frame?.send(st)
    this.pillView?.send({ ...st, mode: 'pill' }) // the pill view only ever renders the pill
  }

  private ensurePill(): FrameHandle {
    if (!this.pillView) {
      this.pillView = this.o.createFrame()
      // Topmost of the panel's views: above the page card and the (hidden) frame.
      if (this.parent) this.parent.addChildView(this.pillView.view)
    }
    return this.pillView
  }

  private ensureFrame(): FrameHandle {
    if (!this.frame) {
      this.frame = this.o.createFrame()
      this.addToParent(this.frame.view)
    }
    return this.frame
  }

  /** The frame goes at insertIndex; web views one above it (they cover the frame's web area). */
  private addToParent(v: View, aboveFrame = false): void {
    if (!this.parent) return
    if (this.insertIndex === undefined) this.parent.addChildView(v)
    else this.parent.addChildView(v, this.insertIndex + (aboveFrame ? 1 : 0))
  }

  /** Create lazily on first show; only the active panel is visible, and only in frame mode with no form open. */
  private applyVisibility(): void {
    const showActive = this.visible && this.mode === 'frame' && this.form === null && this.open
    for (const d of this.defs) {
      const isActive = d.id === this.active
      let v = this.views.get(d.id)
      if (!v && isActive && this.visible && this.mode === 'frame' && this.open) {
        v = this.o.createView(d, {
          onTitle: (t) => this.onTitle(d.id, t),
          onFavicon: (u) => this.onFavicon(d.id, u),
        })
        this.views.set(d.id, v)
        v.setBorderRadius?.(this.radius)
        this.addToParent(v.view, true)
        v.loadURL(d.url)
      }
      if (!v) continue
      if (isActive && showActive) {
        v.setBounds(this.webRect, this.anim)
        v.setVisible(true)
      } else {
        v.setVisible(false)
      }
    }
  }

  /** Unread counts read from each loaded site's page title ("(3) Inbox"), for the rail's badges. */
  private readonly badges = new Map<ID, number>()

  private onTitle(id: ID, title: string): void {
    const n = unreadFromTitle(title)
    if ((this.badges.get(id) ?? null) !== n) {
      if (n) this.badges.set(id, n)
      else this.badges.delete(id)
      this.pushState()
    }
    const d = this.defs.find((x) => x.id === id)
    if (!d || !title.trim() || !this.autoTitle.has(id)) return
    this.autoTitle.delete(id)
    d.title = title.trim().slice(0, 100)
    this.afterChange()
  }
  private onFavicon(id: ID, url: string): void {
    const d = this.defs.find((x) => x.id === id)
    if (!d || d.faviconUrl === url) return
    d.faviconUrl = url
    this.afterChange()
  }
}
