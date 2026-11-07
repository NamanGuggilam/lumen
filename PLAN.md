# Lumen — Plan

Working name: **Lumen** (rename freely; it's one constant in `src/shared/brand.ts` and the `productName` in `electron-builder.yml`).

A desktop browser with SigmaOS's layout, Arc's calm usability, and Vivaldi's customization. Chromium via Electron. Standard browser shortcuts only, with no modal keymaps.

---

## 1. Versions (checked against npm, 2026-11-05)

| Package | Version | Role |
|---|---|---|
| electron | 45.2.x | runtime (Chromium + Node) |
| electron-vite | 6.0.x | build/dev server for main, preload, renderer |
| react / react-dom | 19.3.x | browser UI |
| zustand | 5.0.x | renderer UI state |
| better-sqlite3 | 13.0.x | storage (native module, rebuilt for Electron's ABI) |
| zod | latest 3.x/4.x | settings schema + IPC payload validation |
| electron-builder | 26.18.x | packaging |
| @ghostery/adblocker-electron | 2.20.x | ad/tracker blocking (Phase 6) |
| electron-chrome-extensions | 4.10.x | extensions (Phase 7, evaluate only) |
| vitest | 5.1.x | unit tests |
| @playwright/test | latest | Electron smoke test (`_electron.launch`) |
| typescript | 7.0.x for typecheck (falls back to 5.9 if a tool in the chain breaks on TS 7) |

I'll re-check each API against current docs as I write the code that depends on it. I confirmed two APIs already: `WebContentsView` + `BaseWindow` (current, not deprecated), and the window options `vibrancy: 'sidebar' | 'under-window' | …`, `backgroundMaterial: 'mica' | 'acrylic' | …`, `titleBarStyle: 'hiddenInset'` and `trafficLightPosition`.

---

## 2. Architecture

```
┌──────────────────────────── BaseWindow (transparent, vibrancy) ───────────────────────────┐
│ z0  chromeView   WebContentsView → renderer/chrome.html (React)                            │
│                  full-window, transparent bg; draws the sidebar + empty "content slot"     │
│ z1  tab views    one WebContentsView per *live* tab, positioned into the content slot      │
│                  (1 view normally; 2–4 in split view; web panel view docked at an edge)     │
│ z2  overlayView  WebContentsView → renderer/overlay.html (React), full-window, transparent │
│                  added on top ONLY while an overlay is open (⌘T, ⌘L, ⌘F, Peek, prompts,   │
│                  drag-to-split drop zones, collapsed-sidebar hover reveal)                 │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Why there are two UI views.** Native views always paint above HTML. HTML in the sidebar renderer can never cover a web page, so the floating palette, URL bar, find bar and Peek card have to live in a view stacked *above* the tab views. The overlay view is created once and kept warm. Showing it means `addChildView` (re-adding moves it to the top) plus focus, which keeps ⌘T latency to a single frame.

### Process ownership
- **Main** is the source of truth. It owns windows, views, sessions, SQLite, settings, the archive scheduler, the menu/shortcuts, the ad blocker and downloads.
- **Preload** exposes `window.browserAPI`: typed, small, and with no raw `ipcRenderer`. Every payload is validated with zod in main.
- **Renderer** (chrome + overlay) owns only the UI. Its Zustand stores mirror main's state and receive patches over IPC. It never writes storage directly; it sends intents.
- **Tab pages** get no preload and run with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`.

### State flow
```
renderer intent ──invoke──▶ main handler ──▶ mutate model + SQLite (sync, WAL)
                                            └─▶ broadcast `state:patch` ──▶ chrome + overlay stores
```
Main keeps one in-memory model (`BrowserModel`). SQLite is the persistence layer, written through on each mutation and batched in a transaction per tick.

### Layout
The chrome renderer measures its content-slot `<div>` with a `ResizeObserver` and sends `layout:setContentRect`. Main lays the visible tab views (single or split panes) out inside that rect with `setBounds`. Sidebar resize/collapse animations send rects at most once per animation frame. A pane's rounded corners come from `view.setBorderRadius` (I'll verify that API in Phase 1). The fallback is square corners.

### Tab lifecycle
- **Live**: has a WebContentsView.
- **Discarded**: model only, no view. Restored tabs start discarded and load on first focus, so launch is fast with 200 tabs.
- **Archived**: moved to `archived_tabs`, view destroyed.
- Background live tabs are discarded after N minutes (setting), except tabs that are audible, pinned or in split view.

### Sessions
Each Space gets `session.fromPartition('persist:space-<id>')`. Private windows get `session.fromPartition('private-<uuid>')` (no `persist:` prefix means in-memory only). Each session gets the same setup: permission handler, download handler, ad blocker, user agent (Chrome UA without the `Electron/` token so sites don't sniff it).

---

## 3. Data models (`src/shared/types.ts`)

```ts
type ID = string; // nanoid

interface Space {
  id: ID; name: string; color: string;     // hex
  icon?: string;                           // emoji or built-in icon key
  order: number; createdAt: number;
  partition: string;                       // 'persist:space-<id>'
}

interface Folder { id: ID; spaceId: ID; name: string; collapsed: boolean; order: number; }

interface Tab {
  id: ID; spaceId: ID; folderId?: ID;
  url: string; title: string; faviconUrl?: string;
  pinned: boolean; pinnedUrl?: string;     // pinned "home" URL
  order: number;                           // order within pinned grid / list / folder
  createdAt: number; lastFocusedAt: number; // epoch ms, persisted (drives auto-archive)
  zoom?: number;
  navHistory?: { entries: {url: string; title: string}[]; index: number }; // restore back/forward
}
// runtime-only, never persisted:
interface TabRuntime { loading: boolean; progress: number; audible: boolean; muted: boolean;
  canGoBack: boolean; canGoForward: boolean; crashed: boolean; live: boolean; }

interface ArchivedTab {
  id: ID; spaceId: ID; url: string; title: string; faviconUrl?: string;
  archivedAt: number; reason: 'auto' | 'manual';
}

interface HistoryEntry { id: number; url: string; title: string; visitCount: number;
  typedCount: number; lastVisitAt: number; frecency: number; }

interface Bookmark { id: ID; parentId?: ID; title: string; url?: string; order: number; } // folder if no url
interface Download { id: ID; url: string; path: string; filename: string; state: 'progressing'|'completed'|'cancelled'|'interrupted'; received: number; total: number; startedAt: number; }
interface SiteSettings { origin: string; zoom?: number; adblock?: boolean;
  permissions: Partial<Record<PermissionKind, 'allow' | 'deny'>>; }
interface WebPanel { id: ID; url: string; width: number; order: number; spaceId?: ID; } // global if no spaceId
interface SplitLayout { id: ID; spaceId: ID; tabIds: ID[]; direction: 'row' | 'grid'; sizes: number[]; }
interface WindowSession { bounds: Rectangle; activeSpaceId: ID; activeTabBySpace: Record<ID, ID>;
  sidebar: { width: number; collapsed: boolean }; splits: SplitLayout[]; }
```

### SQLite (`userData/lumen.db`, WAL mode)
Tables: `spaces`, `folders`, `tabs`, `archived_tabs`, `history` (plus a `visits` table for frecency, and an FTS5 table `history_fts(title, url)`), `bookmarks`, `downloads`, `site_settings`, `web_panels`, `kv` (holds `settings` JSON, `window_session` JSON and `schema_version`). Migrations live in a numbered array in `src/main/db/migrations.ts`, applied in a transaction on startup.

**Frecency**: `Σ over the last 10 visits of weight(age) × typeBonus`. Age buckets (Firefox-style): 4d → 100, 14d → 70, 31d → 50, 90d → 30, older → 10. Typed or palette visits get ×2. It's recomputed on visit and stored in the column so ranking is an indexed read.

---

## 4. Settings schema (`src/shared/settings.ts`)

A zod schema is the single source of defaults and types. `SETTINGS_VERSION` plus `migrations[v] (old) => new`. Main loads, migrates and validates the stored JSON, falling back to defaults field by field, then broadcasts. The settings UI is **generated from the schema metadata** (category, label, description, control type), which keeps every option exposed and searchable.

```ts
{
  version: 1,
  appearance: {
    theme: 'system' | 'light' | 'dark',                 // default 'system'
    accent: string,                                     // '#7C6CFF'
    font: { ui: string, size: number },                 // system-ui, 13
    radius: number,                                     // 10
    density: 'compact' | 'comfortable',                 // 'comfortable'
    glass: { blur: number /*0–40px*/, tintOpacity: number /*0–1*/, macVibrancy: 'sidebar'|'under-window', winMaterial: 'mica'|'acrylic' },
    reduceMotion: 'system' | 'on' | 'off',
    customCSS: string,                                  // '' (advanced)
  },
  sidebar: { side: 'left'|'right', width: number /*240*/, collapsed: boolean, titleDisplay: 'full'|'truncate'|'favicon-only', showSpaceNames: boolean },
  tabs: { newTabPosition: 'top'|'bottom', discardAfterMin: number|null /*30*/, restoreOnLaunch: boolean },
  archive: { enabled: boolean /*true*/, afterHours: number /*12*/, exemptAudible: boolean /*true*/, keepDays: number|null /*30*/ },
  search: { engine: 'google'|'duckduckgo'|'kagi'|'bing'|'brave'|'custom', customTemplate: string, suggestions: boolean },
  palette: { maxPerSection: number /*5*/, includeArchived: boolean },
  peek: { fromPinnedTabs: boolean, modifier: 'shift'|'alt'|'none' },
  privacy: { adblock: boolean /*true*/, blockTrackers: boolean, clearPrivateOnClose: true, doNotTrack: boolean },
  downloads: { directory: string, askWhereToSave: boolean },
  shortcuts: Record<CommandId, string>,                 // Electron accelerator strings, CmdOrCtrl-based
  startup: { onboardingDone: boolean },
}
```

**Default shortcuts** (`CmdOrCtrl` maps to ⌘ on macOS and Ctrl elsewhere):
palette ⌘T · urlBar ⌘L · closeTab ⌘W · reopenClosed ⌘⇧T · reload ⌘R · hardReload ⌘⇧R · back ⌘[ · forward ⌘] · space1–9 ⌘1–9 · toggleSidebar ⌘S · find ⌘F · zoomIn/Out/Reset ⌘= ⌘- ⌘0 · print ⌘P · newWindow ⌘N · privateWindow ⌘⇧N · settings ⌘, · archiveTab ⌘⇧D · copyUrl ⌘⇧C · splitView ⌘⇧= (my pick; rebindable).

> ⌘S conventionally means "Save page". Following your spec, it toggles the sidebar, and "Save page as…" moves to the File menu without a shortcut.

**How shortcuts are wired.** Every command is an application `Menu` item with an accelerator. That makes shortcuts work no matter which view has focus, including inside a web page, and gives a native menu bar for free. Rebinding rebuilds the menu. `before-input-event` on tab webContents handles only the few keys a page must not swallow (Esc for overlays).

---

## 5. IPC contract (`src/shared/ipc.ts`, one typed map)

**Renderer → main (`invoke`)**
| Channel | Payload → Result |
|---|---|
| `state:get` | — → `BrowserSnapshot` |
| `layout:setContentRect` | `{x,y,width,height}` |
| `layout:setSidebar` | `{width?, collapsed?}` |
| `tab:create` | `{url?, spaceId?, background?, folderId?}` → `tabId` |
| `tab:activate` / `tab:close` / `tab:archive` | `{tabId}` |
| `tab:navigate` | `{tabId, input}` (URL or search terms; main resolves them) |
| `tab:back` / `tab:forward` / `tab:reload` / `tab:stop` | `{tabId}` |
| `tab:move` | `{tabId, spaceId?, folderId?, index}` |
| `tab:pin` / `tab:unpin` / `tab:returnHome` | `{tabId}` |
| `tab:mute` | `{tabId, muted}` |
| `folder:create/rename/toggle/delete` | … |
| `space:create/update/delete/reorder/activate` | … |
| `archive:list` / `archive:restore` / `archive:delete` | … |
| `palette:query` | `{q, seq}` → deep history results (FTS), merged by the overlay |
| `split:create/update/close` | `{tabIds, sizes}` |
| `peek:open/expand/close` | `{url}` |
| `overlay:open` / `overlay:close` | `{kind: 'palette'|'url'|'find'|'peek'|'prompt'|'dropzones'|'sidebar-reveal'}` |
| `find:start/next/stop` | `{text, forward}` |
| `settings:get` / `settings:set` | `DeepPartial<Settings>` (validated, then broadcast) |
| `bookmarks:*`, `history:*`, `downloads:*`, `siteSettings:*`, `panels:*` | CRUD |
| `permission:respond` | `{requestId, decision, remember}` |

**Main → renderer (`send`)**
`state:patch` (immer-style patches), `tab:runtime` (loading/progress/audible, throttled to 60 Hz), `settings:changed`, `overlay:show {kind, data}`, `find:result`, `permission:request`, `download:progress`, `command` (menu-triggered command ids, e.g. `palette.open`).

---

## 6. Feature design notes

**Frosted glass.**
- macOS: `transparent: true` + `vibrancy: settings.macVibrancy` + `visualEffectState: 'active'`, then a CSS tint layer `rgba(spaceColor, tintOpacity)` over it in the chrome view.
- Windows 11: `backgroundMaterial: 'acrylic' | 'mica'`.
- Linux and older Windows: solid `rgba` fallback.
- Switching Spaces cross-fades `--space-tint` over 180ms.

**What the glass actually blurs, honestly.** OS vibrancy blurs *what's behind the window* (your desktop), and that's correct for the sidebar. For overlays floating over a web page (palette, URL bar, find, Peek), the page content is a separate native surface, so CSS `backdrop-filter` in the overlay view **can't see it**. The closest real equivalent: when an overlay opens, main grabs `tab.webContents.capturePage()` (~5–15ms) and the overlay draws a blurred, dimmed copy of it under the card. It looks like true frosted glass, but it's a snapshot, so a video playing underneath freezes while the palette is open. I think that's fine for a few seconds of palette use. The alternative is a solid card with a soft shadow, available as a setting.

**⌘T palette performance.** Main pushes an in-memory index to the overlay: open tabs (all Spaces), archived tabs, actions, and the top 2,000 history rows by frecency. Each keystroke runs a fuzzy scorer locally in the overlay (target under 2ms, so well within 16ms). In parallel, `palette:query` hits SQLite FTS5 for deeper history and the results merge in when they arrive (stale `seq` responses are dropped). Ranking is a pure function with tests: `score = fuzzy × sectionWeight × (current Space ? 1.3 : 1) × frecencyBoost`.

**URL detection.** Has a scheme; or `localhost[:port]`; or an IP; or a host with a dot and a TLD from a compact list; with no spaces → navigate. Otherwise search.

**Auto-archive.** `selectTabsToArchive(tabs, runtime, now, settings): ID[]` is pure and exhaustively tested. Rule: `!pinned && !(exemptAudible && audible) && !activeInAnyWindow && now - lastFocusedAt ≥ afterHours`. It runs on launch (before views are created, so tabs older than 12h never load) and every 5 minutes. `lastFocusedAt` is written when focus leaves a tab and on quit. Time counts wall-clock, *including while the app is closed* (that's what Arc does). I'll test it with "app closed 13h" and "closed 11h, open 1h+" cases. Archived rows are purged after `keepDays`.

**Split view.** A `SplitLayout` per Space. Main lays out 2–4 views inside the content rect with gutters, and the chrome renders resize handles in the gutters. Problem: while dragging a sidebar row, the mouse is over native tab views, so the chrome renderer gets no drag events there. Fix: on dragstart, show the overlay view in `dropzones` mode (transparent and full-window) so it receives the drag and highlights page-edge drop zones.

**Peek.** Opening a link from a pinned tab, or with the modifier, intercepts it via `setWindowOpenHandler` / `will-navigate` and creates a temporary WebContentsView in the overlay layer, inset to look like a floating card (rounded, with a shadow drawn by the overlay behind it). Expand promotes the view into a real tab with no reload (a WebContents can be re-parented between views).

**Quick window.** Register as a candidate default browser (`app.setAsDefaultProtocolClient('http'|'https')`, plus `CFBundleURLTypes` in the packaged Info.plist). macOS `open-url` and Windows/Linux `second-instance` argv route to a small 900×650 window with a "Move to Space ▾" button that re-parents the WebContents into a main-window tab. This only works in the **packaged** app, since dev builds can't be the default browser.

**Two-finger swipe between Spaces.** A horizontal `wheel` with deltaX in the sidebar drives a live track (`src/shared/spaceSwipe.ts` model + `chrome/sidebar/SwipeTrack.tsx`): 1:1 follow, neighbours beside it, momentum-aware release, rubber band at the ends, `space:activate` once at the end. Electron's `swipe` event needs the macOS "swipe between pages" setting and is only used for page Back/Forward.

**Pinned tabs.** They store `pinnedUrl`. If the current URL's origin+path differs, the row shows "↩ back to pinned URL". Pinned tabs are never archived and never discarded while in split view.

**Ad blocking.** `ElectronBlocker.fromPrebuiltAdsAndTracking(fetch)`, with lists cached to `userData` and refreshed daily, enabled per session. The per-site toggle goes through the blocker's allow-list (verified in Phase 6).

**Permissions.** `setPermissionRequestHandler` + `setPermissionCheckHandler` per session. Unknown → the styled prompt in the overlay; remembered decisions live in `site_settings`. Nothing is granted silently. Fullscreen and clipboard-sanitized-write are auto-allowed, as in Chrome.

**Crash recovery.** On `render-process-gone`, the tab is marked crashed and the content slot shows a "This tab crashed — Reload" screen rendered in the chrome. Main catches `uncaughtException` and logs it to `userData/logs`. The window is only lost if main itself dies, so main stays thin and defensive.

**Chrome import.** Bookmarks from `~/Library/Application Support/Google/Chrome/Default/Bookmarks` (JSON). History from a *copy* of `History` (SQLite; Chrome locks the original) into the `history` table. Passwords and cookies are **not** imported: they're Keychain-encrypted and doing it properly is a security project of its own.

**Custom CSS.** Injected into the *browser UI* (chrome + overlay) via a `<style id="user-css">`, live-updated. Clearly labelled as able to break the UI, with an escape hatch: holding ⌥ during launch starts with custom CSS disabled.

---

## 7. Design tokens (`src/renderer/styles/tokens.css`)

```css
--space-1: 4px; … --space-10: 40px;          /* 4px scale */
--radius-sm: 6px; --radius: var(--user-radius, 10px); --radius-lg: 14px;
--blur: var(--user-blur, 24px); --tint-opacity: var(--user-tint, .18);
--space-tint: #7C6CFF;                        /* active Space colour */
--bg, --bg-elevated, --fg, --fg-muted, --border, --accent, --danger
--shadow-1: 0 1px 2px rgb(0 0 0/.06), 0 4px 12px rgb(0 0 0/.06);
--shadow-overlay: 0 12px 40px rgb(0 0 0/.22);
--dur: 180ms; --ease: cubic-bezier(.2,.8,.2,1);  /* 0ms under reduced motion */
--font-ui: system-ui, -apple-system, "Segoe UI", sans-serif;
```
Light and dark are token sets on `:root[data-theme]`. Theme JSON (import/export) is just a map of these tokens plus the Space colours.

---

## 8. Folder layout

```
src/
  main/        index.ts · window.ts · views/ (TabManager, LayoutEngine, OverlayHost, Peek)
               model/ (BrowserModel, archive.ts) · db/ (connection, migrations, repos)
               sessions.ts · menu.ts (commands + accelerators) · ipc.ts · permissions.ts
               downloads.ts · adblock.ts · importers/chrome.ts · quickWindow.ts
  preload/     chrome.ts (window.browserAPI) · overlay.ts
  renderer/    chrome.html · overlay.html · src/{chrome,overlay,components,stores,styles}
  shared/      types.ts · ipc.ts · settings.ts · commands.ts · url.ts · ranking.ts · brand.ts
tests/         unit/ (vitest) · e2e/smoke.spec.ts (Playwright _electron)
```

---

## 9. Phases and acceptance criteria

| Phase | Done when |
|---|---|
| **0 Plan** | This file + CLAUDE.md, reviewed by you |
| **1 Skeleton** | `npm run dev` opens a frameless glass window. The sidebar has traffic lights, back/fwd/reload and a progress line. One tab browses real sites. ⌘L opens the floating URL bar (Enter / Esc / copy). Smoke test passes. |
| **2 Tabs & Spaces** | Multiple tabs, pinning, folders, drag reorder. Physics/Apps/School seeded with separate cookie jars (verified by logging into a site in one Space only). Quit + relaunch restores everything, including the back/forward stack. Store and DB tests pass. |
| **3 ⌘T palette** | Tabs/history/search/actions/(archived) sections, URL detection, under 16ms local ranking measured in a test, keyboard-only use. |
| **4 Archive & Arc** | 12h auto-archive incl. the restart case, Done ✓, Archive page, split view (2–4, drag to split), Peek, quick window (packaged). |
| **5 Customization** | Theme editor with live preview + JSON import/export, generated searchable settings page, shortcut rebinding, web panels, custom CSS, layout options. |
| **6 Polish & safety** | Ad blocking (per-site), styled permission prompts, downloads manager, private windows, crash screen, find bar, zoom/print, animations + reduced motion, onboarding + Chrome import. |
| **7 Extensions** | Written evaluation of what works (likely: content scripts, basic popups, some MV3) and what doesn't (Chrome Web Store install flow, many `chrome.*` APIs). Built only after you decide. |
| **8 Packaging** | Signed-if-possible `.dmg` (arm64 + x64), Windows NSIS `.exe`, Linux AppImage. |

After every phase: run it, fix errors, write a summary in `CHANGELOG.md`, commit.

---

## 10. Risks and limits

1. **Glass over pages is a snapshot, not live blur** (see §6). It's a hard platform limit, and snapshot-blur is the closest honest alternative.
2. **Code signing.** Without an Apple Developer ID ($99/yr), the macOS build is unsigned: first launch needs right-click → Open, and it can't be notarized. Windows unsigned builds trigger SmartScreen. Everything still works locally.
3. **Default-browser / quick window** needs the packaged app (Phase 4 tests it via `npm run build:mac`).
4. **Some sites block Electron** (e.g. Google sign-in has blocked "embedded browsers" before). Mitigations: Chrome-like UA, no `Electron/` token, no preload in tab pages. If Google sign-in still refuses, the fallback is completing that sign-in in a system-browser flow. I'll flag it the moment I see it.
5. **DRM video** (Netflix, Spotify web) needs Widevine, which stock Electron lacks. castLabs' Electron fork adds it and requires their (free) signing service. Out of scope unless you want it.
6. **Extensions**: partial at best. See Phase 7.
7. **Memory**: mitigated by lazy restore + background discard.
8. **better-sqlite3 + Electron 45 ABI**: rebuilt via `electron-builder install-app-deps` on postinstall. If prebuilds lag behind Electron 45, it compiles from source with your Command Line Tools (fine on your Mac).

---

## 11. Decisions after review (2026-11-05)

1. **Overlay layer is `setVisible(false)` whenever nothing is open.** It never swallows clicks, scroll or focus. Closing returns focus to the page. Covered by `tests/unit/overlayHost.test.ts` + `tests/e2e/smoke.spec.ts`.
2. **Glass snapshot is downscaled** (`appearance.glass.snapshotScale`, default 0.125) before blurring. The overlay paints first and the snapshot fades in. Measured: open→paint median ~33ms, capture+downscale ~24ms. The `overlayStyle: 'solid'` setting skips the snapshot. To try later: `View.setBackgroundBlur()` (new in Electron) may allow live blur over the page.
3. **Shortcuts on Windows/Linux**: `autoHideMenuBar: true` keeps menu accelerators alive. `before-input-event` on every WebContents we own is the second dispatch path. It calls `preventDefault()`, which also suppresses the menu accelerator, so each command fires once.
4. **Auto-archive**: `archive.countClosedTime` (default on). On launch, if tabs were archived, show the toast "N tabs archived · Restore".
5. **Lazy restore**: only the active tab of the current Space loads on launch. Everything else loads on click.
6. **Single-pane layout is computed in main** from the sidebar width (no renderer→main rect round-trip, so resize never lags a frame). `layout:setContentRect` is reserved for split view.
7. **DRM**: the future path is castLabs' Electron fork (Widevine). Not now.
