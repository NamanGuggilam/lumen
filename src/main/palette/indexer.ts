/** Builds the PaletteIndex pushed to the overlay, and rebuilds it lazily on change. Main process. */
import type { Scene } from '../../shared/scenes'
import { COMMANDS, type CommandId } from '../../shared/commands'
import type { ArchivedTab, HistoryEntry, ID, Space, Tab } from '../../shared/model'
import { PALETTE_HISTORY_LIMIT, type PaletteActionEntry, type PaletteBookmarkEntry, type PaletteIndex } from '../../shared/palette'
import type { BookmarkRow } from '../db/repos'
import { searchTemplate, type Settings } from '../../shared/settings'

export const PALETTE_ARCHIVED_LIMIT = 2000
export const PALETTE_BOOKMARK_LIMIT = 20_000

/** Link rows with their folder path ("Bookmarks bar / Physics"), in tree order. Pure. */
export function bookmarkEntries(rows: readonly BookmarkRow[]): PaletteBookmarkEntry[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const pathOf = (id: string | null): string => {
    const parts: string[] = []
    for (let n = id ? byId.get(id) : undefined, guard = 0; n && guard < 32; n = n.parentId ? byId.get(n.parentId) : undefined, guard++) if (n.title) parts.unshift(n.title)
    return parts.join(' / ')
  }
  return rows
    .filter((r) => r.kind === 'url' && r.url)
    .slice(0, PALETTE_BOOKMARK_LIMIT)
    .map((r) => {
      const folder = pathOf(r.parentId)
      return { id: r.id, title: r.title, url: r.url!, ...(folder ? { folder } : {}), addedAt: r.addedAt }
    })
}
export const PALETTE_NOTIFY_DEBOUNCE_MS = 300

export interface IndexerDeps {
  model: { openTabs: readonly Tab[]; spaces: readonly Space[]; activeSpaceId: ID | null }
  db: {
    history: { topByFrecency(limit: number): HistoryEntry[] }
    archived: { list(o: { limit?: number; offset?: number }): ArchivedTab[] }
    /** Optional so existing callers/mocks keep working. */
    bookmarks?: { all(): BookmarkRow[] }
  }
  settings: Settings
  /** Tabs to leave out (task Zen parks them). */
  hiddenTabs?: ReadonlySet<ID>
  /** Saved scenes (optional so existing callers/mocks keep working). */
  scenes?: readonly Scene[]
}

const ENGINE_NAMES: Record<Exclude<Settings['search']['engine'], 'custom'>, string> = {
  google: 'Google',
  duckduckgo: 'DuckDuckGo',
  kagi: 'Kagi',
  bing: 'Bing',
  brave: 'Brave Search',
}

export function engineName(s: Settings): string {
  if (s.search.engine !== 'custom') return ENGINE_NAMES[s.search.engine]
  try {
    return new URL(s.search.customTemplate.replace('%s', 'x')).host.replace(/^www\./, '')
  } catch {
    return 'the web'
  }
}

const EXTRA_KEYWORDS: Partial<Record<CommandId, string[]>> = {
  'tab.close': ['close', 'done', 'archive'],
  'tab.reopen': ['undo close', 'restore'],
  'nav.reload': ['refresh'],
  'nav.hardReload': ['refresh', 'cache'],
  'page.devtools': ['inspect', 'console', 'devtools'],
  'focus.toggle': ['distraction'],
  'zen.toggle': ['zen', 'focus', 'calm', 'distraction', 'block sites', 'rest'],
  'appearance.toggleStyle': ['nebula', 'classic', 'liquid glass', 'glass', 'translucent', 'colour', 'color', 'theme', 'gradient', 'background'],
  'tabs.toggleLayout': ['horizontal tabs', 'vertical tabs', 'tab bar', 'tab strip', 'top bar', 'layout'],
  'sidebar.toggle': ['sidebar', 'hide', 'pin'],
  'rightPanel.toggle': ['panel', 'hide', 'pin'],
  'url.copy': ['copy link', 'address'],
  'tab.incognito': ['private', 'incognito window', 'private browsing'],
  'find.open': ['find in page', 'search page', 'ctrl f', 'look for'],
  'page.askClaude': ['claude', 'ai', 'summarize', 'ask', 'explain', 'chat'],
  'page.save': ['download', 'html', 'offline', 'save as', 'export'],
  'page.viewSource': ['html', 'code', 'source', 'developer'],
  'nav.stop': ['cancel', 'halt', 'loading'],
  'notes.new': ['note', 'write', 'jot', 'memo', 'notepad', 'scratch'],
  'page.translate': ['translate', 'language', 'english', 'foreign', 'original'],
  'page.tools': ['menu', 'more', 'extensions', 'zoom', 'controls', 'options', 'tools'],
  'tab.lock': ['pin', 'pinned'],
  'tab.moveToSpace': ['move', 'send'],
  'split.open': ['side by side'],
  'zoom.reset': ['zoom', '100%'],
  'page.print': ['pdf'],
}

/** Actions catalogue: every user command plus Space/theme/settings actions. */
export function buildActions(spaces: readonly Space[], activeSpaceId: ID | null, s: Settings, scenes: readonly Scene[] = []): PaletteActionEntry[] {
  const out: PaletteActionEntry[] = []
  const cmd = (id: CommandId, title: string = COMMANDS[id].label, keywords: string[] = []) =>
    out.push({
      key: `cmd:${id}`,
      title,
      keywords: [...(EXTRA_KEYWORDS[id] ?? []), ...keywords],
      shortcut: s.shortcuts[id] || undefined,
      action: { kind: 'command', id },
    })
  cmd('tab.new')
  out.push({ key: 'space:new', title: 'New Space', keywords: ['create space', 'workspace'], action: { kind: 'createSpace' } })
  cmd('settings.open', 'Open settings', ['preferences', 'options', 'config'])
  cmd('downloads.open', 'Open downloads', ['files', 'saved', 'download list'])
  const theme = s.appearance.theme
  out.push(
    {
      key: 'theme:toggle',
      title: 'Toggle dark mode',
      keywords: ['appearance', 'theme', 'night'],
      action: { kind: 'setTheme', theme: theme === 'dark' ? 'light' : 'dark' },
    },
    { key: 'theme:light', title: 'Use light theme', keywords: ['appearance', 'theme', 'day'], action: { kind: 'setTheme', theme: 'light' } },
    { key: 'theme:system', title: 'Use system theme', keywords: ['appearance', 'theme', 'auto'], action: { kind: 'setTheme', theme: 'system' } },
  )
  for (const sp of spaces)
    if (sp.id !== activeSpaceId)
      out.push({
        key: `space:${sp.id}`,
        title: `Switch to ${sp.name}`,
        keywords: ['space', 'go to', sp.name],
        action: { kind: 'activateSpace', spaceId: sp.id },
      })
  // Scenes: open or delete a saved one. (Saving is typing "scene" and a name.)
  for (const sc of scenes) out.push({ key: `scene:open:${sc.id}`, title: `Open scene: ${sc.name}`, keywords: ['scene', 'restore', 'arrangement', 'tabs'], action: { kind: 'openScene', id: sc.id } })
  out.push({ key: 'scene:save', title: 'Save a scene: type "scene" and a name', keywords: ['scene', 'save', 'arrangement', 'session'], action: { kind: 'saveScene', name: '' } })
  for (const sc of scenes) out.push({ key: `scene:delete:${sc.id}`, title: `Delete scene: ${sc.name}`, keywords: ['scene', 'remove'], action: { kind: 'deleteScene', id: sc.id } })
  for (const id of Object.keys(COMMANDS) as CommandId[]) {
    if (id === 'tab.new' || id === 'settings.open' || id === 'downloads.open' || /^space\.[1-9]$/.test(id)) continue
    cmd(id)
  }
  return out
}

export function buildPaletteIndex(deps: IndexerDeps, version = 0, history?: HistoryEntry[]): PaletteIndex {
  const { model, db, settings, scenes, hiddenTabs } = deps
  const spaces = model.spaces.filter((sp) => sp.kind !== 'quick') // Quick Search is temporary: never listed
  const activeSpaceId = model.activeSpaceId ?? spaces[0]?.id ?? ''
  const hist = history ?? db.history.topByFrecency(PALETTE_HISTORY_LIMIT)
  return {
    version,
    activeSpaceId,
    spaces: spaces.map((s) => ({ id: s.id, name: s.name, color: s.color, icon: s.icon, kind: s.kind })),
    tabs: model.openTabs.filter((t) => !hiddenTabs?.has(t.id)).map((t) => ({
      id: t.id,
      spaceId: t.spaceId,
      title: t.customTitle || t.title,
      url: t.url,
      faviconUrl: t.faviconUrl,
      lastFocusedAt: t.lastFocusedAt,
      locked: t.pinned,
    })),
    history: hist.map((h) => ({
      url: h.url,
      title: h.title,
      frecency: h.frecency,
      lastVisitAt: h.lastVisitAt,
      visitCount: h.visitCount,
    })),
    bookmarks: bookmarkEntries(db.bookmarks?.all() ?? []),
    archived: db.archived.list({ limit: PALETTE_ARCHIVED_LIMIT }).map((a) => ({
      id: a.id,
      spaceId: a.spaceId,
      title: a.title,
      url: a.url,
      faviconUrl: a.faviconUrl,
      archivedAt: a.archivedAt,
    })),
    actions: buildActions(spaces, activeSpaceId, settings, scenes),
    engineName: engineName(settings),
    searchTemplate: searchTemplate(settings),
  }
}

export interface IndexerCore {
  db: IndexerDeps['db']
  model: IndexerDeps['model'] & { onChange(l: () => void): () => void }
  /** Live settings (read on every build). */
  readonly settings: Settings
  onSettings(l: (s: Settings, prev: Settings) => void): () => void
  readonly scenes?: readonly Scene[]
  onScenes?(l: () => void): () => void
  readonly zenParked?: ReadonlySet<ID>
  onZen?(l: () => void): () => void
}

/** Caches the index, rebuilds lazily when dirty, and notifies (debounced) on any source change. */
export class PaletteIndexer {
  private cached: PaletteIndex | null = null
  private history: HistoryEntry[] | null = null
  private version = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<(i: PaletteIndex) => void>()
  private readonly offs: (() => void)[]

  constructor(
    private readonly core: IndexerCore,
    private readonly debounceMs = PALETTE_NOTIFY_DEBOUNCE_MS,
  ) {
    this.offs = [core.model.onChange(() => this.dirty()), core.onSettings(() => this.dirty()), ...(core.onScenes ? [core.onScenes(() => this.dirty())] : []), ...(core.onZen ? [core.onZen(() => this.dirty())] : [])]
  }

  get(): PaletteIndex {
    if (!this.cached) {
      this.history ??= this.core.db.history.topByFrecency(PALETTE_HISTORY_LIMIT)
      this.cached = buildPaletteIndex(
        { model: this.core.model, db: this.core.db, settings: this.core.settings, scenes: this.core.scenes, hiddenTabs: this.core.zenParked },
        ++this.version,
        this.history,
      )
    }
    return this.cached
  }

  markHistoryDirty(): void {
    this.history = null
    this.dirty()
  }

  onChange(l: (i: PaletteIndex) => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  dispose(): void {
    for (const off of this.offs) off()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.listeners.clear()
  }

  private dirty(): void {
    this.cached = null
    if (this.timer || this.listeners.size === 0) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.listeners.size === 0) return
      const idx = this.get()
      for (const l of this.listeners) l(idx)
    }, this.debounceMs)
  }
}
