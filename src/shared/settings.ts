import { ZEN_DEFAULT_EXCEPTIONS, ZEN_DEFAULT_SITES } from './zen'
import { z } from 'zod'
import { COMMAND_IDS, DEFAULT_SHORTCUTS, type CommandId } from './commands'

export const SETTINGS_VERSION = 45

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)

const shortcutsShape = Object.fromEntries(
  COMMAND_IDS.map((id) => [id, z.string().default(DEFAULT_SHORTCUTS[id])]),
) as Record<CommandId, z.ZodDefault<z.ZodString>>

export const SettingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION).default(SETTINGS_VERSION),
  appearance: z
    .object({
      theme: z.enum(['system', 'light', 'dark']).default('system'),
      /** Empty = the theme's own accent (terracotta, tuned per light/dark). */
      accent: z.union([hex, z.literal('')]).default(''),
      font: z
        .object({
          ui: z.string().default('Inter Variable'),
          /** Serif for calm moments (greeting, empty states). */
          serif: z.string().max(100).default('Newsreader Variable'),
          size: z.number().min(10).max(20).default(13),
        })
        .prefault({}),
      /** Theme editor surface colours per mode. '' = the built-in warm neutrals. */
      colors: z
        .object({
          light: z.object({ background: z.union([hex, z.literal('')]).default(''), surface: z.union([hex, z.literal('')]).default('') }).prefault({}),
          dark: z.object({ background: z.union([hex, z.literal('')]).default(''), surface: z.union([hex, z.literal('')]).default('') }).prefault({}),
        })
        .prefault({}),
      /** Page-card corner radius; rows (−2) and dialogs (+4) derive from it. */
      radius: z.number().min(0).max(24).default(10),
      /** Gap between the window edge and the floating page card. 0 = edge to edge. */
      pageInset: z.number().min(0).max(24).default(8),
      density: z.enum(['compact', 'comfortable']).default('comfortable'),
      /**
       * Window look. 'classic': warm, neutral glass. 'nebula': the window frame and sidebar take the Space's colour
       * as a soft gradient (solid: nothing behind the window shows through). 'glass': Liquid Glass, in the manner of
       * macOS: the window is far more see-through (the system blur of what is behind it shows), and tabs, chips,
       * tiles and cards are clear rounded pieces with a bright edge.
       */
      style: z.enum(['classic', 'nebula', 'glass']).default('classic'),
      /** Nebula: how much of the Space's colour the window takes (0 = barely, 1 = strong). */
      colorStrength: z.number().min(0).max(1).default(0.5),
      glass: z
        .object({
          blur: z.number().min(0).max(40).default(24),
          tintOpacity: z.number().min(0).max(1).default(0.14),
          macVibrancy: z.enum(['sidebar', 'under-window']).default('sidebar'),
          /**
           * Liquid Glass on macOS: 'window' keeps the window's own blurred frame round everything; 'none' takes
           * it away, so the tabs, buttons and the page each hover over the desktop as pieces of their own. Read
           * when a window is created (a see-through window cannot be switched on later): applies to new windows.
           */
          frame: z.enum(['window', 'none']).default('window'),
          winMaterial: z.enum(['mica', 'acrylic']).default('acrylic'),
          /** 'glass' = blurred page snapshot behind overlays, 'solid' = opaque card. */
          overlayStyle: z.enum(['glass', 'solid']).default('glass'),
          /** Page snapshot is downscaled by this factor before blurring (speed). */
          snapshotScale: z.number().min(0.05).max(1).default(0.125),
        })
        .prefault({}),
      reduceMotion: z.enum(['system', 'on', 'off']).default('system'),
      /** Animation speed multiplier for every duration (0.5 = twice as fast, 2 = half speed). */
      motionScale: z.number().min(0.5).max(2).default(1),
      customCSS: z.string().default(''),
      /** Each Space tints the sidebar with its colour (a soft glow behind the tab column). */
      ambientSpaces: z.boolean().default(true),
      /** Dock icon while Lumen runs (macOS): 'serif' = C (also the bundle icon), 'glow' = A, 'card' = B. */
      appIcon: z.enum(['serif', 'glow', 'card']).default('serif'),
    })
    .prefault({}),
  sidebar: z
    .object({
      /** Phase 2.75: 'auto' = hidden until you move to the edge; 'pinned' = docked (page card shrinks). */
      mode: z.enum(['auto', 'pinned']).default('auto'),
      side: z.enum(['left', 'right']).default('left'),
      width: z.number().min(180).max(480).default(248),
      collapsed: z.boolean().default(false),
      titleDisplay: z.enum(['full', 'truncate', 'favicon-only']).default('truncate'),
      showSpaceNames: z.boolean().default(true),
      /** Space rail: a filled colour circle (default) or the Space's monochrome Lucide glyph. No emoji anywhere. */
      spaceIconStyle: z.enum(['circle', 'icon']).default('icon'),
      /** Slim URL pill (lock + domain of the current tab) between the top bar and Favorites. Click opens ⌘L. */
      showUrlPill: z.boolean().default(true),
      /** Auto-hide mode: keep the narrow Space rail on screen while the tab column is hidden. */
      keepRailVisible: z.boolean().default(false),
      /** ⌘-click a link opens it as a subpage nested under its tab (one level, collapsible). */
      /** Tabs a page opens (click, ⌘-click, window.open) become its subpages (name kept from when it was ⌘-click only). */
      subpagesOnCmdClick: z.boolean().default(true),
      /** Hold ⌘ while hovering a Space in the rail to preview its tabs in the column without switching. */
      railPeek: z.boolean().default(true),
      /** Offer a smart folder when several loose tabs in a Space are on the same site. */
      suggestFolders: z.boolean().default(true),
    })
    .prefault({}),
  /** Phase 2.75: shared edge-reveal behaviour for both sides. */
  edges: z
    .object({
      /** Moving toward the edge reveals at once; this is the wait when resting there (or after sliding along it). */
      revealDelayMs: z.number().min(0).max(1000).default(40),
      hideDelayMs: z.number().min(0).max(3000).default(200),
      /** A revealed sidebar stays open while the pointer is within this many px past its edge. */
      leaveMarginPx: z.number().min(0).max(120).default(32),
      /** Moving toward an edge reveals within this distance (px) of it, and when the pointer flies out through it. */
      approachZonePx: z.number().min(0).max(120).default(32),
      /** Speed toward the edge (px/ms) that reveals from the approach zone; slower drift must reach the hot strip. */
      approachFlickPxPerMs: z.number().min(0.01).max(10).default(1.5),
      /** Cursor speed toward the edge (px/ms) that counts as an intentional flick: reveal with no delay. */
      flickPxPerMs: z.number().min(0.01).max(10).default(0.05),
      /** Sidebar / right panel slide durations (before the global motion speed multiplier). */
      openMs: z.number().min(60).max(600).default(220),
      closeMs: z.number().min(60).max(600).default(120),
      /** Width of the invisible trigger strip at each window edge. */
      hotZonePx: z.number().min(1).max(24).default(10),
      /** Faint brightening of the gutter glass at a hidden edge (never a shape). Off by default. */
      showHints: z.boolean().default(false),
    })
    .prefault({}),
  rightPanel: z
    .object({
      mode: z.enum(['auto', 'pinned']).default('auto'),
      /** Mini width. Wide/Full sizes are relative to the window (see shared/panels.ts). */
      width: z.number().min(280).max(2400).default(360),
      /** Wide size, as a fraction of the window. */
      wideFraction: z.number().min(0.3).max(0.8).default(0.5),
      /** Drag-resize cap for the Mini width, as a fraction of the window. */
      maxFraction: z.number().min(0.4).max(0.8).default(0.6),
      /** Slide-out of the right panel (a wide native view with no fade: it needs longer than the left card). */
      closeMs: z.number().min(60).max(600).default(260),
    })
    .prefault({}),
  panels: z
    .object({
      /** Music services, each its own panel in the right panel (in this order). Empty = no music panels. */
      musicServices: z
        .array(z.enum(['spotify', 'youtube-music', 'apple-music', 'soundcloud', 'custom']))
        .max(5)
        .transform((l) => [...new Set(l)])
        .default(['spotify']),
      musicCustomUrl: z.string().default(''),
    })
    .prefault({}),
  nowPlaying: z
    .object({
      /** Floating pill while the RIGHT PANEL's media plays and the panel is hidden (tabs never show it). */
      pill: z.boolean().default(true),
    })
    .prefault({}),
  tabs: z
    .object({
      /** ⌘W: 'done' moves the tab to the Archive (restorable); 'close' discards it. */
      closeBehavior: z.enum(['done', 'close']).default('done'),
      /** Where a new tab lands in the list (and in a folder): the end, like SigmaOS (owner's choice). */
      newTabPosition: z.enum(['top', 'bottom']).default('bottom'),
      /**
       * The tab bar across the top is always there. This is what the sidebar shows beside it. 'vertical': the tabs
       * too (the full list, folders expanding in place). 'horizontal': only what persists (Favorites, locked tabs,
       * folders); a folder clicked there opens its tabs in the bar.
       */
      layout: z.enum(['vertical', 'horizontal']).default('vertical'),
      restoreOnLaunch: z.boolean().default(true),
      /** Two-finger swipe on a page goes back / forward (when the page itself can't scroll that way). */
      swipeNavigation: z.boolean().default(true),
      /** Switching away from a tab playing a video pops the video out (picture in picture); coming back puts it back. */
      autoPictureInPicture: z.boolean().default(true),
      /** Tabs you have not been on for a while fade and narrow in the bar (and fade in the sidebar). Nothing closes. */
      fadeIdle: z.boolean().default(true),
      /** Days without a visit before a tab starts to fade; it is fully faded at four times this. */
      fadeAfterDays: z.number().min(1).max(60).default(2),
      /** On a research paper's page, pointing at a citation, equation number, figure reference or footnote shows it in a card. */
      paperMode: z.boolean().default(true),
    })
    .prefault({}),
  archive: z
    .object({
      /** Tabs you close with Done stay in the Archive this long. (Idle tabs are never archived or put to sleep automatically.) */
      keepDays: z.number().min(1).nullable().default(30),
    })
    .prefault({}),
  search: z
    .object({
      engine: z.enum(['google', 'duckduckgo', 'kagi', 'bing', 'brave', 'custom']).default('google'),
      customTemplate: z.string().default('https://www.google.com/search?q=%s'),
      suggestions: z.boolean().default(true),
    })
    .prefault({}),
  profile: z
    .object({
      /** Used in the new-tab greeting ("Good evening, …"). Set in onboarding, editable in settings. */
      name: z.string().max(60).default(''),
    })
    .prefault({}),
  peek: z
    .object({
      /** Links from Locked tabs that lead to another site open in Peek instead of navigating the Locked tab. */
      fromLockedTabs: z.boolean().default(true),
      /** ⌘⇧+click a link to Peek it (instead of opening a foreground tab). */
      modifierClick: z.boolean().default(true),
    })
    .prefault({}),
  palette: z
    .object({
      /** Results shown per section in the ⌘T palette. */
      maxPerSection: z.number().int().min(1).max(20).default(5),
      /** Include archived tabs in ⌘T results. */
      includeArchived: z.boolean().default(true),
      /** ⌘T also finds text inside the pages you have open ("In open pages"). Private Spaces are never searched. */
      searchPageText: z.boolean().default(true),
    })
    .prefault({}),
  /** Built-in password manager (encrypted with the macOS Keychain; no extension needed). */
  passwords: z
    .object({
      /** Offer your saved logins when you click a sign-in field. */
      autofill: z.boolean().default(true),
      /** After you sign in, offer to save (or update) the password. Never in Incognito. */
      offerToSave: z.boolean().default(true),
    })
    .prefault({}),
  extensions: z
    .object({
      /** Extension id opened by the Password Manager shortcut ('' = none chosen). */
      passwordManagerId: z.string().max(64).default(''),
    })
    .prefault({}),
  privacy: z
    .object({
      /** Built-in ad & tracker blocking (all Spaces, panels, private Spaces). */
      adblock: z.boolean().default(true),
      /** Hostnames where blocking is off (e.g. "example.com" also covers its subdomains). */
      adblockExceptions: z.array(z.string().max(253)).max(500).default([]),
      /** Ask sites not to track or sell your data: sends `DNT: 1` and `Sec-GPC: 1` on every request. */
      doNotTrack: z.boolean().default(false),
      /** Keep the trail: which page led to which, drawn as a map on lumen://trail. Never kept for Incognito Spaces. */
      trail: z.boolean().default(true),
      /** Days of trail kept (days you saved under a name are kept regardless). */
      trailKeepDays: z.number().min(1).max(365).default(30),
    })
    .prefault({}),
  zen: z
    .object({
      /** Sites that rest while Zen is on (a site covers its subdomains). */
      sites: z.array(z.string().max(253)).max(200).default(ZEN_DEFAULT_SITES),
      /** Never rested, even when a listed site covers them. */
      exceptions: z.array(z.string().max(253)).max(200).default(ZEN_DEFAULT_EXCEPTIONS),
      /** Zen also hides the sidebars and clears the tab bar down to the tab you are on. */
      hideChrome: z.boolean().default(true),
    })
    .prefault({}),
  clippings: z
    .object({
      /** Minutes between loads of a clipping's page out of sight (a page you have open is read every minute instead). */
      refreshMinutes: z.number().min(5).max(240).default(15),
    })
    .prefault({}),
  calendar: z
    .object({
      /** Calendar Spaces: when an event starts and a Space matches it, offer to switch. Turning it on is what makes macOS ask for calendar access. */
      spaces: z.boolean().default(false),
      /** Show the event under way or coming up at the end of the tab bar. */
      showNext: z.boolean().default(true),
      /** Offer the switch this many minutes before the event starts. */
      leadMinutes: z.number().min(0).max(30).default(1),
    })
    .prefault({}),
  downloads: z
    .object({
      /** Folder for downloads; '' = the system Downloads folder. */
      directory: z.string().default(''),
      askWhereToSave: z.boolean().default(false),
    })
    .prefault({}),
  network: z
    .object({
      /** Offline error page: quietly retry when the connection comes back. */
      autoRetryOffline: z.boolean().default(true),
      /** How often (seconds) to check for the connection while an offline page is showing. */
      offlinePollSeconds: z.number().int().min(1).max(60).default(3),
    })
    .prefault({}),
  developer: z
    .object({
      /** Dev-only: every animation runs 10× slower so it can be inspected. */
      slowMotion: z.boolean().default(false),
    })
    .prefault({}),
  startup: z
    .object({
      homeUrl: z.string().default('https://www.google.com'),
      onboardingDone: z.boolean().default(false),
    })
    .prefault({}),
  shortcuts: z.object(shortcutsShape).prefault({}),
})

export type Settings = z.infer<typeof SettingsSchema>

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({})

/** Migrations from version N to N+1, keyed by N. */
const migrations: Record<number, (s: Record<string, unknown>) => Record<string, unknown>> = {
  // v1 → v2 (Phase 2.75): the old collapse flag becomes the edge mode; everything new takes defaults.
  1: (s) => {
    const sidebar = { ...((s.sidebar as Record<string, unknown>) ?? {}) }
    if (sidebar.collapsed === true) sidebar.mode = 'auto'
    else if (sidebar.collapsed === false && sidebar.mode === undefined) sidebar.mode = 'auto'
    return { ...s, sidebar, version: 2 }
  },
  // v2 → v3: adds `advanced` (defaults fill it in).
  2: (s) => ({ ...s, version: 3 }),
  // v3 → v4: adds privacy, downloads, developer, appearance.motionScale (defaults fill them in).
  3: (s) => ({ ...s, version: 4 }),
  // v4 → v5: adds `palette` (defaults fill it in).
  4: (s) => ({ ...s, version: 5 }),
  // v5 → v6: adds `peek` (defaults fill it in).
  5: (s) => ({ ...s, version: 6 }),
  // v6 → v7: snappier edges. Old default delays move to the new defaults; custom values are kept.
  6: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.revealDelayMs === 120) edges.revealDelayMs = 40
    if (edges.hideDelayMs === 300) edges.hideDelayMs = 150
    return { ...s, edges, version: 7 }
  },
  // v7 → v8 (Phase 5): adds appearance.colors, appearance.font.serif, privacy.doNotTrack (defaults fill them in).
  7: (s) => ({ ...s, version: 8 }),
  // v8 → v9 (Phase 6): adds `network` (offline auto-retry; defaults fill it in).
  8: (s) => ({ ...s, version: 9 }),
  // v9 → v10: edge hints are off by default now (the old pill read as a bar inside the gutter).
  // The old default (true) becomes false; nobody had a reason to opt in to the old look.
  9: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.showHints === true) edges.showHints = false
    return { ...s, edges, version: 10 }
  },
  // v10 → v11: one music service becomes a list (each its own panel). Your current pick is kept.
  10: (s) => {
    const panels = { ...((s.panels as Record<string, unknown>) ?? {}) }
    if (typeof panels.musicPreset === 'string') panels.musicServices = [panels.musicPreset]
    delete panels.musicPreset
    return { ...s, panels, version: 11 }
  },
  // v11 → v12: adds appearance.appIcon (defaults fill it in).
  11: (s) => ({ ...s, version: 12 }),
  // v12 → v13: Google sign-in now runs in a clean, bare session and presents as Firefox by default
  // (measured: Chrome identity is rejected at the identifier step, Firefox passes). The old default
  // ('chrome') becomes 'firefox'; Chrome stays available as the fallback.
  12: (s) => {
    const advanced = { ...((s.advanced as Record<string, unknown>) ?? {}) }
    if (advanced.googleSignInMode === 'chrome') advanced.googleSignInMode = 'firefox'
    return { ...s, advanced, version: 13 }
  },
  // v13 → v14: faster sidebars. Moving toward an edge reveals instantly (any real approach speed counts);
  // the reveal delay now only applies when resting at the edge. Old defaults move to the new ones;
  // values you chose yourself are kept.
  13: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.revealDelayMs === 40) edges.revealDelayMs = 100
    if (edges.flickPxPerMs === 1.5) edges.flickPxPerMs = 0.05
    if (edges.openMs === 180) edges.openMs = 140
    if (edges.closeMs === 150) edges.closeMs = 120
    return { ...s, edges, version: 14 }
  },
  // v14 → v15: Sigma-style sidebar (Space rail + tab column): sidebar.spaceIconStyle / keepRailVisible /
  // subpagesOnCmdClick, extensions.passwordManagerId, and new commands (defaults fill them in).
  14: (s) => ({ ...s, version: 15 }),
  // v15 → v16: Google sign-in compatibility (Firefox mode, identity script) was removed; drop its settings.
  15: (s) => {
    const rest = { ...s }
    delete rest.advanced
    return { ...rest, version: 16 }
  },
  // v16 → v17: Snooze's default ⌥⌘H collided with macOS "Hide Others"; it moves to ⌥⇧⌘H. A custom binding is kept.
  16: (s) => {
    const shortcuts = { ...((s.shortcuts as Record<string, unknown>) ?? {}) }
    if (shortcuts['tab.snooze'] === 'Alt+CmdOrCtrl+H') shortcuts['tab.snooze'] = 'Alt+Shift+CmdOrCtrl+H'
    return { ...s, shortcuts, version: 17 }
  },
  // v17 → v18: the Space rail shows Lucide glyphs by default (spaceIconStyle 'icon'); the old default 'circle' moves to it.
  17: (s) => {
    const sidebar = { ...((s.sidebar as Record<string, unknown>) ?? {}) }
    if (sidebar.spaceIconStyle === 'circle') sidebar.spaceIconStyle = 'icon'
    return { ...s, sidebar, version: 18 }
  },
  // v18 → v19: no emoji anywhere and the rail goes back to colour circles ('icon' and 'emoji' both map to 'circle';
  // the owner prefers circles). sidebar.showUrlPill is new (default on, filled in by the schema).
  18: (s) => {
    const sidebar = { ...((s.sidebar as Record<string, unknown>) ?? {}) }
    if (sidebar.spaceIconStyle === 'icon' || sidebar.spaceIconStyle === 'emoji') sidebar.spaceIconStyle = 'circle'
    return { ...s, sidebar, version: 19 }
  },
  // v19 → v20: the floating sidebar is more forgiving (owner: "closes way too easily"): the hide delay's old
  // default 150ms becomes 400ms, and edges.leaveMarginPx (default 32) is new. Custom values are kept.
  19: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.hideDelayMs === 150) edges.hideDelayMs = 400
    return { ...s, edges, version: 20 }
  },
  // v20 → v21 (owner: "opens way too quickly, kind of ugly"; closing "a few ms more reactive"): the open slide
  // becomes 220ms (also replacing very fast values ≤ 140ms, e.g. the owner's earlier 60ms experiment), and the
  // hide delay's 400ms default becomes 320ms. The close slide is left as set.
  20: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (typeof edges.openMs === 'number' && edges.openMs <= 140) edges.openMs = 220
    if (edges.hideDelayMs === 400) edges.hideDelayMs = 320
    return { ...s, edges, version: 21 }
  },
  // v21 → v22 (owner: "the sensing itself should be quicker"; "right sidebar closes immediately"): resting at an
  // edge reveals after 40ms (was 100), the minimum trigger strip is 10px (was 6), and the right panel gets its own
  // slide-out duration, rightPanel.closeMs (180ms). Custom values are kept.
  21: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.revealDelayMs === 100) edges.revealDelayMs = 40
    if (edges.hotZonePx === 6) edges.hotZonePx = 10
    return { ...s, edges, version: 22 }
  },
  // v22 → v23: the right panel's slide-out still read as "closes immediately": it now eases in and out (not
  // accelerate-only, which spent most of the distance in the last frames) over 260ms (was 180ms default).
  22: (s) => {
    const rightPanel = { ...((s.rightPanel as Record<string, unknown>) ?? {}) }
    if (rightPanel.closeMs === 180) rightPanel.closeMs = 260
    return { ...s, rightPanel, version: 23 }
  },
  // v23 → v24: edges.approachZonePx (default 32) is new: heading for an edge reveals before the thin hot strip,
  // and flying out of the window through it counts. Defaults fill it in.
  23: (s) => ({ ...s, version: 24 }),
  // v24 → v25 (owner: left sidebar "closes too slowly"): the hide delay's 320ms default becomes 200ms.
  24: (s) => {
    const edges = { ...((s.edges as Record<string, unknown>) ?? {}) }
    if (edges.hideDelayMs === 320) edges.hideDelayMs = 200
    return { ...s, edges, version: 25 }
  },
  // v25 → v26: Arc-style pinning. The top grid (Favorites) is "Pinned"; its shortcut moves from ⇧⌘D to ⌘D like Arc
  // (custom bindings kept).
  25: (s) => {
    const shortcuts = { ...((s.shortcuts as Record<string, unknown>) ?? {}) }
    if (shortcuts['tab.favorite'] === 'Shift+CmdOrCtrl+D') shortcuts['tab.favorite'] = 'CmdOrCtrl+D'
    return { ...s, shortcuts, version: 26 }
  },
  // v26 → v27: SigmaOS-style rail (owner's reference screenshots): Spaces show monochrome Lucide line icons on a
  // tinted square instead of colour circles. Circles stay available in Settings. tabs.swipeNavigation is new
  // (default on, filled in by the schema).
  26: (s) => {
    const sidebar = { ...((s.sidebar as Record<string, unknown>) ?? {}) }
    if (sidebar.spaceIconStyle === 'circle') sidebar.spaceIconStyle = 'icon'
    return { ...s, sidebar, version: 27 }
  },
  // v27 → v28: new tabs open at the bottom of the list (owner: "the tab should open at the bottom"); the old default
  // 'top' moves to it.
  27: (s) => {
    const tabs = { ...((s.tabs as Record<string, unknown>) ?? {}) }
    if (tabs.newTabPosition === 'top') tabs.newTabPosition = 'bottom'
    return { ...s, tabs, version: 28 }
  },
  // v28 → v29: built-in passwords, auto picture in picture, ambient Space colours, rail peek (all new, defaults fill in).
  28: (s) => ({ ...s, version: 29 }),
  // v29 → v30 (owner: the sidebar sometimes opens "immediately and too quickly"): the edge trace showed those were
  // slow drifts (under 1 px/ms) 20-32px from the edge while working near the page's left. edges.approachFlickPxPerMs
  // (new, default 1.5) is the speed needed to reveal from the approach zone; real reaches measured 2.5-33 px/ms.
  29: (s) => ({ ...s, version: 30 }),
  // v30 → v31: palette.searchPageText (new, defaults fill in).
  30: (s) => ({ ...s, version: 31 }),
  // v31 → v32: sidebar.suggestFolders (new, defaults fill in).
  31: (s) => ({ ...s, version: 32 }),
  // v32 → v33: tabs.layout (new, default 'vertical' = unchanged).
  32: (s) => ({ ...s, version: 33 }),
  // v33 → v34: appearance.style (new, default 'classic' = unchanged).
  33: (s) => ({ ...s, version: 34 }),
  // v34 → v35: appearance.colorStrength (new, defaults fill in).
  34: (s) => ({ ...s, version: 35 }),
  // v35 → v36: sidebar.calendar (new, off by default).
  35: (s) => ({ ...s, version: 36 }),
  // v36 → v37: sidebar.calendar removed again (owner dropped "Up next"); a saved value is ignored on load.
  36: (s) => ({ ...s, version: 37 }),
  // v37 → v38: tabs.fadeIdle / tabs.fadeAfterDays (new, defaults fill in).
  37: (s) => ({ ...s, version: 38 }),
  // v38 → v39: privacy.trail / privacy.trailKeepDays (new, defaults fill in).
  38: (s) => ({ ...s, version: 39 }),
  // v39 → v40: tabs.paperMode (new, defaults fill in).
  39: (s) => ({ ...s, version: 40 }),
  // v40 → v41: calendar.* (calendar Spaces; new, off by default).
  40: (s) => ({ ...s, version: 41 }),
  // v41 → v42: clippings.refreshMinutes (live clippings; new, defaults fill in).
  41: (s) => ({ ...s, version: 42 }),
  // v42 → v43 (owner, 2026-12-11: "make my browser liquid glass"): appearance.style gains 'glass', and a saved
  // style moves to it. Classic and Nebula stay selectable; a fresh profile still starts on Classic.
  42: (s) => ({ ...s, appearance: { ...((s.appearance as Record<string, unknown>) ?? {}), style: 'glass' }, version: 43 }),
  // v43 → v44: zen.* (Zen: resting sites, exceptions, whether the chrome hides; new, defaults fill in).
  43: (s) => ({ ...s, version: 44 }),
  // v44 → v45 (owner, 2026-12-12: "the encompassed outline will be removed and the top bar will just be hovering
  // tabs"): appearance.glass.frame (new). A profile already on Liquid Glass moves to the floating look; others
  // keep the framed window.
  44: (s) => {
    const a = (s.appearance as Record<string, unknown>) ?? {}
    if (a.style !== 'glass') return { ...s, version: 45 }
    return { ...s, appearance: { ...a, glass: { ...((a.glass as Record<string, unknown>) ?? {}), frame: 'none' } }, version: 45 }
  },
}

/**
 * Load untrusted stored settings: migrate forward, then validate. Invalid
 * sections fall back to their defaults instead of discarding everything.
 */
export function loadSettings(raw: unknown): Settings {
  let data: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
  let v = typeof data.version === 'number' ? data.version : SETTINGS_VERSION
  if (v > SETTINGS_VERSION) data = {} // from a newer build; don't guess
  while (v < SETTINGS_VERSION) {
    const m = migrations[v]
    if (m) data = m(data)
    v++
  }
  data.version = SETTINGS_VERSION

  const full = SettingsSchema.safeParse(data)
  if (full.success) return full.data

  const repaired: Record<string, unknown> = { version: SETTINGS_VERSION }
  for (const [key, section] of Object.entries(SettingsSchema.shape)) {
    if (key === 'version') continue
    const r = (section as z.ZodType).safeParse(data[key])
    repaired[key] = r.success ? r.data : undefined
  }
  return SettingsSchema.parse(repaired)
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

export function mergeSettings(base: Settings, patch: DeepPartial<Settings>): Settings {
  const merge = (a: unknown, b: unknown): unknown => {
    if (b === undefined) return a
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      const out: Record<string, unknown> = { ...(a as Record<string, unknown>) }
      for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v)
      return out
    }
    return b
  }
  return SettingsSchema.parse(merge(base, patch))
}

export const SEARCH_TEMPLATES: Record<Exclude<Settings['search']['engine'], 'custom'>, string> = {
  google: 'https://www.google.com/search?q=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
  kagi: 'https://kagi.com/search?q=%s',
  bing: 'https://www.bing.com/search?q=%s',
  brave: 'https://search.brave.com/search?q=%s',
}

export function searchTemplate(s: Settings): string {
  return s.search.engine === 'custom' ? s.search.customTemplate : SEARCH_TEMPLATES[s.search.engine]
}
