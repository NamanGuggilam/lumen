# Changelog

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
