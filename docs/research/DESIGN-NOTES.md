# Design notes from Arc & SigmaOS research (2026-11-05)

Two research agents surveyed the official help docs, release notes and reviews. **Neither found primary sources for pixel metrics**, so the sizes below are our proposals and should be checked against screenshots. Where the research conflicts with the user's spec, the spec wins (per-Space pinned tabs, ⌘T palette, 12h archive default).

Context: Arc is being sunset (Dec 22, 2026). SigmaOS appears unmaintained since early 2025.

## Adopted

| Area | Decision | Source signal |
|---|---|---|
| Pinned grid | 3 cols (4 when wide), ~44px square tiles, 8px gap | Arc favorites grid (unverified sizes) |
| Tab rows | 32px comfortable / 28px compact, hover-only ×, a right-side action slot for Done ✓ | Arc rows; SigmaOS ✓ on the right of the row |
| Sidebar focus | Dim content slightly when the window is unfocused | Arc 2023 release notes |
| Empty sidebar | Double-click → new tab | Arc release notes |
| Collapse | Hover reveal: 6px edge hot zone, ~150ms delay, 200ms slide | Arc behavior + SigmaOS "hover flicker" complaint |
| Collapse (later) | Three states: full / icon rail / hidden | SigmaOS's top layout complaint (sidebar too wide, no mini mode) |
| Space switching | Horizontal slide + tint cross-fade, ⌘1–9, swipe | Arc swipe animation |
| Archive | Configurable incl. off (Arc's "can't disable" was a top complaint), restore to original Space, searchable in ⌘T, toast on launch | Arc archive article + Reddit |
| Split view | Drag to content edge; per-pane URL; up to 4 | Arc release notes |
| Peek | Shift+click or links from pinned tabs → centered card over dimmed page; Esc dismisses; "Open as tab" | Arc release notes |
| Quick window | Re-clicking the same external link resurfaces the existing window | Arc Little Arc notes |
| Palette actions | Hover "×" to delete a history suggestion | Arc release notes |
| Shortcuts | ⌘-modified only, no bare-letter keys (SigmaOS's biggest complaint was single-key shortcuts firing in web text fields) | SigmaOS review |
| Memory | Auto-discard idle tabs; never pinned/audible | Both browsers |

## Candidates for later phases
- Page "card" inset (~8px, rounded) on the tinted background, as a layout option (spec currently says edge to edge).
- Space gradient (2 stops) and grain in the theme editor.
- Nested "child" tabs opened with a modifier (SigmaOS subpages).
- Snooze with a time picker (SigmaOS's "Web Browser Zero"; no visible snoozed list there, so it's an opportunity).
- Focus mode: hide all chrome.
- Full export of Spaces/tabs/archive (Arc couldn't export Today tabs or splits).

## Avoid
- Forced accounts and proprietary sync.
- Archive that can't be disabled.
- Bare-letter shortcuts.
- A sidebar that's too wide with no smaller state.
