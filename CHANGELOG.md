# Changelog

## Phase 2 — Tabs & Spaces (2026-11-05)
Built with parallel agents: two researchers (Arc and SigmaOS layout, see `docs/research/DESIGN-NOTES.md`) and three builders in isolated worktrees (SQLite storage, pure tab/Space model + auto-archive, sidebar UI). I integrated their work.

**Works**
- **Spaces**: Physics ⚛️ / Apps 🧩 / School 🎓 seeded on first run. Each has its own colour, emoji and **separate cookie jar** (`persist:space-<id>` partition). Create, edit, delete and reorder Spaces. Switch with ⌘1–9, the switcher dots, or a two-finger swipe, with a slide + tint cross-fade.
- **Tabs**: multiple tabs, ⌘T new tab (URL bar in new-tab mode until the Phase 3 palette), ⌘W close, ⌘⇧T reopen, Ctrl+Tab cycling. `window.open` and target=_blank links open new tabs (background-tab disposition respected).
- **Pinned tabs** grid with home URL and a "↩ back to pinned URL" button. **Folders**: collapsible, renameable. **Drag & drop**: reorder, into/out of folders, pin/unpin, and onto a Space dot to move a tab (its view reloads in the new Space's cookie jar).
- **SQLite persistence** (better-sqlite3, WAL): Spaces, folders, tabs (incl. back/forward stack), archive, history with frecency + FTS5, settings, window bounds and session.
- **Lazy restore**: on launch only the active tab of the current Space loads. Idle background tabs are discarded after 30 min (never audible ones).
- **Auto-archive**: 12h default, including time while closed (`archive.countClosedTime`). Runs at launch before any view exists and every 5 min. Pinned, audible and visible tabs are exempt. Toast "N tabs archived · Restore" restores to the original Space.
- **Collapsed sidebar hover-reveal**: rest the cursor on the edge for 150ms. The sidebar floats in the overlay layer sized to the sidebar strip only, so the page stays interactive, with a blurred page strip behind it. macOS traffic lights hide while collapsed.
- **Security**: permissions are now deny-by-default (Electron grants all by default). Styled prompts come in Phase 6.
- **History**: every http(s) visit is recorded, with a typed-navigation bonus (ready for the Phase 3 palette).

**Bugs found and fixed during integration**
- Re-entrant view sync destroyed newly created tabs mid-load (`loadURL` emits events synchronously). Fixed with a sync guard and by recording bookkeeping before creating views.
- The sidebar and model disagreed on folder/tab ordering. Added a tested adapter in main.
- macOS ⌘W was bound to both Close Tab and Close Window. Close Window is now ⌘⇧W.

**Tests**: 153 unit (storage, frecency, model incl. a property-based ordering test, archive restart cases, sidebar DnD/swipe, IPC index adapter) + 14 e2e (incl. relaunch → restore, lazy-load check, 13h archive across a real restart, cookie isolation, hover-reveal bounds).

**Known gaps**
- Drag-to-reorder folders themselves and Space dots isn't built; use the editor's move buttons.
- Archived tabs restore to the top of the loose list, not their old folder.
- The closed-tab stack (⌘⇧T) doesn't survive a restart.
- Packaging must unpack `better-sqlite3` from asar (Phase 8).

## Phase 1 — Skeleton (2026-11-05)
**Works**
- Frameless window. macOS: hiddenInset traffic lights + `sidebar` vibrancy with a tint layer. Windows: acrylic + custom window controls, menu bar auto-hidden. Linux: solid fallback.
- Sidebar: back / forward / reload-or-stop, active tab row (favicon, title, thin loading line), drag-to-resize, ⌘S collapse.
- One tab in its own `WebContentsView` (sandboxed, no preload, persistent partition). Chrome-like UA without the `Electron/` token.
- ⌘L floating glass URL bar: URL fully selected, Enter navigates (URL or search), Esc / click-outside dismisses, copy button, focus returns to the page.
- Overlay layer hidden with `setVisible(false)` when idle. Downscaled page snapshot gives a frosted backdrop.
- Typed preload bridge (`window.browserAPI`) with channel allow-lists; every IPC payload validated with zod in main.
- Versioned settings schema (zod) with defaults, per-section repair and migrations scaffold. Theme tokens applied live.
- Shortcuts via the app menu plus a `before-input-event` fallback. Zoom, print, devtools.
- Basic crash screen with Reload.
- Tests: 40 unit (URL parsing, settings, accelerators, overlay host) and 7 e2e (launch, overlay hide + focus return, Esc, ⌘L from a focused page, navigate via URL bar, <100ms open, sidebar toggle).

**Not yet**
- Settings are in memory only (SQLite in Phase 2).
- Popups (`window.open`) navigate the current tab until multi-tab lands.
- Collapsed-sidebar hover reveal comes in Phase 2.
