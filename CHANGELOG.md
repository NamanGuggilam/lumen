# Changelog

## Floating window frame (2026-12-12)

- **Window frame: Floating** (`appearance.glass.frame`, Settings → Appearance; owner: "the encompassed outline will be removed and the top bar will just be hovering tabs"). Liquid Glass on macOS only. The window is created see-through with no material and no shadow (`transparent`, no `vibrancy`), so there is no frame round everything: each tab, chip and button hovers over the desktop as its own piece, the page is a card of its own, and a sidebar kept in the window is a card too. Pieces lift a little under the pointer and the active tab stands on a soft accent light.
- Nothing blurs what is behind a piece in this look (the system blur belonged to the window, and Electron has no per-piece material), so the pieces carry more of Lumen's tone to stay readable (`--lg-fill*` retuned under `[data-frame='none']`).
- Later the same day (owner: "still a bit too transparent"): the floating pieces' fills raised to 0.84–0.98, so they read as nearly solid.
- The framed window as well (owner: "less transparent and glassy"): its tone over the system blur raised from 0.24–0.3 to 0.52–0.56 and the top sheen roughly halved.
- Read when a window is created: changing the setting applies to new windows (restart). Settings v44 → v45; a profile already on Liquid Glass moves to Floating, others stay Framed.
- Dev tool: `node scripts/float-shot.mjs <out.png> [light|dark]` photographs a real window in the look (temporary profile).

## Glass turned down a touch; tab icon seated (2026-12-12)

- **Liquid Glass, slightly less** (owner: "decrease the liquid glass by the tiniest bit"): `--lg-rim` 0.94/0.41, `--lg-glow` 0.5/0.14, `--lg-backdrop` saturate 1.85, `--lg-window` 0.3/0.24.
- **Tab icon** (glass style): the icon bead sits in the pill's left end with equal gaps left, top and bottom (padding derived from `--tabstrip-height` and `--favicon`), and its drop shadow is gone so it no longer spills onto the pill. Measured in the gallery: 2 px left, top and bottom.
- **Default browser:** Lumen is now this Mac's default browser (owner's choice, made through the system prompt). No code change. Ledge's `desk open` and NotchPad's plan links open pages in it.

## Zen clock and pulls, glass icons, Free Memory (2026-12-12)

- **Zen contract v3** (shared with Ledge and NotchPad): the state may carry `until` (a timed session; Ledge and NotchPad end it). The Zen marker in the tab bar shows the minutes (left in a timed session, else in). A page Zen turns back because you tried to go there (not a tab already open when Zen began) is one line in `DeskZen/pulls.jsonl`; NotchPad shows the count when Zen ends. Never written in tests (`logZenPull` is absent under `LUMEN_TEST`).
- **Liquid Glass icons** (owner: "make the icons glassier"): a site's icon in the sidebar and the tab bar sits in a glass bead with light across its top half; the Space rail's and tab bar's icon buttons are beads at rest.
- **Free Memory** (`tabs.unloadOthers`, ⌥⇧⌘U, Window menu): by hand only. Unloads every page that is not on screen, not playing sound and not in picture-in-picture; the tabs stay and load again at the same scroll position when opened. Idle tabs are still never put to sleep automatically (owner's rule of 2026-11-21 stands).
- Measured and not shipped: turning off Chromium's spare page process made no difference here (4 renderers, about 450 MB, either way).

## Liquid Glass, clearer (2026-12-12)

- **The window** carries about half as much of Lumen's own tone over the system blur (`--lg-window` 0.5/0.42 to 0.26/0.2, light/dark), so more of what is behind the window shows.
- **The pieces** (tabs, chips, tiles, rows) have lighter fills, a brighter top rim, and light caught under the top edge and along the foot (`--lg-glow`, part of `--lg-edge`).
- **Floating cards** (command bar, floating sidebar) are clearer over their blurred page copy (`--lg-card` 0.66/0.72, `--lg-float` 0.68/0.72).
- **Diagnostics:** the edge trace writes a `space` line whenever the Space shown to the window changes (owner saw the sidebar refuse a Space switch for about a second; the trace had no record of switches).

## Task Zen, and the Zen state file moved (2026-12-11)

- **Contract v2.** The shared state is now `~/Library/Application Support/DeskZen/state.json` (the `Zen/` folder belongs to the Zen Browser; Lumen no longer reads or writes there and deletes nothing in it). JSON: `{"on", "since", "task"?, "allow"?: [bare domains], "music"?}`. The notification is unchanged and may arrive again mid-session (when `allow` is filled in): `core.setZen()` is idempotent and re-plans on a changed list. Lumen's own Zen command writes on / off only, so turning Zen off from Lumen clears the task.
- **Task Zen** (the state names a task, "ACT prep"):
  - *Which tabs stay:* tabs with a whole word of the task (three letters or more) in the title or address ("Wiley ACT Prep" stays; "Activity" and "react.dev" do not), tabs on a suggested (`allow`) site, and then every tab on a kept tab's site. If nothing belongs to the task, the tab you were on stays.
  - *Everything else is parked,* in every Space: left out of the tab bar, the sidebar and the command bar. Nothing about them is changed in the model (order, groups, folders, subpages), so they come back exactly as they were; a parked page that was loaded is covered, paused and muted, not unloaded. Tabs opened during the task are never parked. Pinned sites show only when they are on one of the task's sites. You are moved off a parked tab.
  - *Pages:* a page may open only on the kept tabs' sites, the suggested sites, and the search engine's own host; Lumen's own pages are unaffected. Anything else, including a search result (also one reached through a redirect: `will-redirect` is watched now), shows the card "Zen: ACT prep. This site is not part of it." and is never requested.
  - *The right panel* is not held to the task (only the plain resting list applies there), and the window is not cleared, so the panel stays in reach.
  - *The marker* in the tab bar reads "Zen: ACT prep".
- **Music:** with `"music": true`, when Zen turns on and nothing is playing, the first music panel is loaded out of sight (`PanelHost.warm`) and play is pressed through the rail's own control path, retried a few times while the site loads. It never restarts or skips what is playing. Under `LUMEN_TEST` only against a local page.
- **Split view:** a resting pane now shows the card in its frame (it was blank).
- Re-applying Zen no longer lifts a card that still holds (a card stays while the address it was shown for still rests).
- Code: `zenTaskPlan` / `zenTaskAllows` / `zenTabMatches` / `zenSite` in `src/shared/zen.ts`; `core.zenTask`, `zenParked`, `zenBlocksPanel`; the snapshot leaves parked tabs out (`BrowserWindow.snapshot`); `ZenCard` in `App.tsx`.
- Tests: `zen.test.ts` (contract v2, word matching, the plan, sites, the allowlist), `zen.spec.ts` (task Zen with local pages: parking and exact return, allowed and resting pages, redirect, new tab, right panel, a later `allow`, music; split-view card).
- A resting address that Lumen itself is about to load (a typed address, a new tab, a restored tab) is now checked before the load starts, so it is never requested; the stop inside the navigation event remains as a backstop for loads started elsewhere, where a request can occasionally get out before it is stopped.
- Limits: next / previous tab can still try a parked tab (you are sent back to a free one in that Space; in a Space with none, the parked tab shows the card); "site" is the last two labels of the host (three under suffixes like .co.uk), not the full public-suffix list; music was only tried on a local page, and real sites may refuse a play that is not a click; not tried on live sites.

## Zen (2026-12-11)

One switch for the whole Mac (it lives in the Ledge dock app); Lumen follows it and can flip it.

- **The shared state:** `~/Library/Application Support/Zen/state.json` holds `{"on": bool, "since": epoch ms}` (missing or unreadable means off); the distributed notification `com.naman.zen.changed` is posted when it changes. Lumen reads the file at launch and on every notification (`systemPreferences.subscribeNotification`, `src/main/index.ts`). **View, Zen** (Ctrl+Cmd+Z, also in the command bar) flips it from the browser: Lumen writes the file and posts the notification (`systemPreferences.postNotification`).
- **While Zen is on:**
  - *Calm window* (setting `zen.hideChrome`, on): focus mode is turned on (sidebars and right panel away) and the tab bar is cleared down to the tab you are on, with a small "Zen" marker that turns it off. When Zen goes off, focus mode goes off again only if Zen was what turned it on.
  - *Resting sites* do not load in tabs: Lumen's own card ("This site is resting while Zen is on", Go back, Turn Zen off) is shown instead and the site is never asked for the page. A page of theirs that was already open is covered by the card, paused and muted. When Zen goes off the cards go, the sound is as you left it, and a tab that never loaded loads.
  - *Right panel:* a resting site does not open (a message says so); if it was open it closes, and it is paused and muted.
- **Which sites:** Settings, Zen. `zen.sites` (default: crunchyroll.com, netflix.com, hulu.com, disneyplus.com, max.com, primevideo.com, twitch.tv, tiktok.com, instagram.com, x.com, twitter.com, facebook.com, reddit.com, youtube.com; a site covers its subdomains) and `zen.exceptions` (default: music.youtube.com, so music stays on). Settings v44.
- Code: `src/shared/zen.ts` (pure: state parsing, `zenBlocks`), `core.zen` / `setZen` / `toggleZen` / `zenBlocks`, `LiveTab.rest` / `wake` and its navigation hooks (`will-navigate`, `did-start-navigation`), `BrowserWindow.applyZen`, tab runtime `zenBlocked`, snapshot `zen`.
- Tests never read or write the real state file (`LUMEN_TEST`): they call `core.setZen()`. `zen.test.ts`; `zen.spec.ts` with local pages (`localhost` and its subdomains stand for the resting site).
- Found on the way: calling `webContents.stop()` from inside `did-start-navigation` takes the whole app down; the stop is deferred one turn.
- Limits: in split view the card is not drawn (the resting pane is blank); a resting right-panel site gets a message, not a card; requests a resting page makes from an already open tab are not cut off (it is paused, muted and hidden, not unloaded); nothing was tried on the live sites; the notification path was not exercised end to end (no other app posted it during testing).

## Liquid Glass: neutral, and Lumen's own pages are glass (2026-12-11)

Owner: "it is liquid glass but still it has a green outline ... pure liquid glass ... same with settings".

- **No Space colour under glass.** The green was the Space colour: the wash over the window (seen as a coloured band round the page card), the active row, the active Space's square in the rail, section headings, grips, and group and family chips. All are neutral now: clear fills, white rims, neutral shadows. What keeps a colour: a group's dot and the thin line under its tabs (the colour you gave it), and the accent on selection and focus rings.
- **Dark theme bug fixed:** the glass token block was outranked by `:root[data-theme='dark']` in `tokens.css`, so in dark the ambient Space glow and the old row tokens came back. The block now repeats its attribute to outrank it.
- **Settings, Downloads and Trail are glass.** Their view was already see-through; under glass the page card behind them is clear too (`.page-card.internal`, set when the page is a `lumen://` one), their page background is transparent, and the Settings menu, cards, search and inputs, Downloads rows and the Trail's day list are clear pieces with the rim. Trail cards stay solid (the map's lines run behind them).
- `glassStyle.spec.ts` now sets a pure green Space colour and checks, in dark and light, that the window, active row, rail square, page card, active tab and sidebar paint only greys.

## Window style: Liquid Glass (2026-12-11)

Owner: "make my browser liquid glass ... since that is what apple designed".

- New value of `appearance.style`: **`glass`** ("Liquid Glass" in Settings, Appearance, Window style; the View, Window Style command now steps Classic, Nebula, Liquid Glass). Settings v43: a saved style moves to `glass`; a fresh profile still starts on Classic; Classic and Nebula stay selectable.
- **What is the real system material and what is drawn.** The window is see-through and macOS blurs what is behind it (the window's vibrancy, as in Classic, but Lumen now lays its own colour over it at 0.5 / 0.42 instead of 0.94 / 0.88, so the desktop shows). The glass pieces on top are CSS: a clear fill, a bright rim along the top edge, a faint rim all round, a darker foot, a soft drop shadow. Apple's own Liquid Glass material (`NSGlassEffectView`) is not offered by Electron's `BaseWindow` options (`vibrancy`, `visualEffectState`, `backgroundMaterial` are the documented ones) and needs a native module, which the engine decision rules out. So nothing bends light at the edges.
- **Surfaces:** window background (sheen across the top, a wash of the Space colour by `appearance.colorStrength`); top tab bar (tabs, group and family chips, the pins chip and pins, clippings, the calendar chip, the buttons are capsules; the active tab is the brightest capsule and floats instead of joining the page card); sidebar (active row, pinned tiles, address pill, an open folder as one clear panel, rail buttons); the page card (bright rim, deeper soft shadow); the command bar and other overlay cards and the floating sidebar (clearer, over their blurred copy of the page, kept solid enough for AA text on any page colour); toasts, the find bar and the right panel (rim only: they are separate native views over the live page, so a see-through fill would show raw page text); Downloads rows and Trail cards.
- All of it is `src/renderer/src/styles/glass.css` (imported by `base.css`): tokens `--lg-*` in one block, colours through `light-dark()` so one set of rules serves both themes, selectors starting at `[data-style='glass']`. Quiet text levels are stepped up as in Nebula.
- Gallery: "Window style: Liquid Glass". Tests: `settings.test.ts` (the move, the command's order), `tests/e2e/glassStyle.spec.ts` (alpha, capsules, floating active tab, the card does not move, the style reaches the overlay view; `LUMEN_SHOT=<prefix>` saves real window captures in light and dark).
- Looked at in real window captures (light and dark, sidebar docked, a tab group, the command bar open). A window capture does not include the desktop behind the window, so how the wallpaper shows through was not seen.

## Live clippings (2026-12-11)

- **View, Pin Part of This Page…** (Ctrl+Cmd+C, also in the command bar): the piece of the page under the pointer is outlined; a click pins it (the page never sees the click), Esc cancels. It appears at the end of the tab bar as the site's icon and the piece's current text ("91%", "4 : 1").
- **Kept up to date:** while a tab is on that page, the piece is read from it every minute. Otherwise the page is loaded out of sight every `clippings.refreshMinutes` (15) in the Space it was pinned in, so sign-ins apply; that view is never shown, is muted, cannot open windows and is destroyed after the read (`src/main/clippings/backgroundRead.ts`). If the piece is no longer found, the old text stays, dimmed.
- Click a clipping to go to its page; right-click: Open its page, Refresh now, Remove. Up to 12. Not for Incognito pages.
- Code: `src/shared/clippings.ts` (pure helpers and the picker / read scripts, isolated world 1009), stored in kv (`clippings`), `clipFromPage` / `refreshClippings` in `browserWindow.ts`, IPC `clip:*`, snapshot `clippings`. Settings v42.
- Limits: it pins an element, not a free rectangle, and shows its text only (no image of the piece). The piece is found again by its place in the page, so a site that rearranges its page loses it. A page that needs a fresh sign-in reads as missing. Not tried on live sites.
- Tests: `clippings.test.ts`, `clippings.spec.ts`.

## Calendar Spaces (2026-12-11)

- When an event on your calendar is starting and a Space has its name, Lumen offers to switch: "AP Physics is about to start. Switch to Physics?" with Switch / Not now. Offered once per event, from `calendar.leadMinutes` (1) before the start until ten minutes in, and not when you are already in that Space.
- Matching: the Space's name as whole words in the event's title, else in the calendar's name (the calendar "School" and the Space "School"); the longest name wins. Inbox, Quick Search, Incognito and names under three letters never match.
- The end of the tab bar shows the event under way or coming up in the next 12 hours ("AP Physics · in 12 min"); click it to go to its Space.
- **Off by default** (Settings, General, Calendar Spaces): turning it on is what makes macOS ask for calendar access. It reads the Mac's own calendars (EventKit, so Google Calendar synced through Internet Accounts is included) with the small `lumen-calendar` helper, which is back (`native/lumen-calendar.swift`, `scripts/build-native.mjs`, the calendar usage strings in Info.plist). Nothing leaves the Mac. The helper never runs under `LUMEN_TEST`.
- Settings v41: `calendar.spaces`, `calendar.showNext`, `calendar.leadMinutes`. Code: `src/shared/calendarSpaces.ts` (pure), `src/main/calendar/calendarSpaces.ts`, toast kind `calendarSpace`, snapshot `upNext`.
- Not verified: the helper against the real calendar and the macOS permission prompt (the owner has to turn it on). The earlier "Up next" list in the sidebar stays removed.
- Tests: `calendarSpaces.test.ts`, `calendarSpaces.spec.ts`.

## Paper mode (2026-12-11)

- On a research paper's web page, pointing at a citation, an equation number, a figure or table reference or a footnote mark shows what it points to in a small card next to the pointer (the reference text, the equation itself), so you keep your place. The card stays while the pointer is on it (links inside it work) and goes on scroll, Esc or when the pointer leaves.
- A page counts as a paper when it has the scholarly meta tags publishers use (`citation_title`, `citation_doi`), is LaTeXML output (arXiv's web versions, ar5iv) or is on arxiv.org. Section links and links to other pages show nothing.
- **View, Open Paper as a Web Page (arXiv)** (Ctrl+Cmd+P, also in the command bar): from an arXiv abstract or PDF, goes to `arxiv.org/html/<id>`, where paper mode works.
- How: `paperModeScript()` in `src/shared/paperMode.ts`, run in isolated world 1008 when a tab finishes loading (`browserWindow.ts`). It exposes nothing to the page and sends nothing anywhere. Settings v40: `tabs.paperMode` (on).
- Limits: it does not work inside the PDF viewer (use the web version); "where was this symbol defined" is not built; tested on a local LaTeXML-shaped page, not on live publisher sites; arXiv has no web version for some older papers.
- Tests: `paperMode.test.ts`, `paperMode.spec.ts`.

## Trail map (2026-12-11)

- Lumen records every page you land on and the step it came from: the page before it in the same tab, or the page whose link opened it in a new tab (`core.recordTrail`, table `trail`, DB schema 16). Never for Incognito Spaces; a reload or a restored tab reloading its page adds nothing.
- **The page:** View, Trail (Shift+Cmd+Y) or "Trail" in the command bar opens `lumen://trail`. Days on the left; the day's map on the right: one card per page, a line to the page it came from. A path in one tab runs level; a link opened in a new tab branches off (accent line). Click a card to go back to that page (its tab if it is still on it, else a new tab). A box dims everything that does not match what you type.
- **Keeping a day:** name it ("Kerr hole") and it is kept past the retention time. Delete removes a day.
- Settings v39, Privacy: `privacy.trail` (on) and `privacy.trailKeepDays` (30). Clearing history clears the trail of the same range.
- Code: `src/shared/trail.ts` (pure: origin, layout, days), `TrailRepo`, `src/renderer/src/trail/`, IPC `trail:*`, command `trail.open`.
- Known limit: a link opened from a subpage is drawn as coming from the subpage's parent tab (the model keeps one level of "opened from").
- Tests: `trail.test.ts`, `trail.spec.ts`.

## Scenes (2026-12-11)

- A scene is a saved arrangement of a Space: its web tabs in order, the one you were on, how far each loaded tab was scrolled, the split view, and the open right-panel site.
- **Save:** in the command bar type `scene` and a name ("scene Physics"); the first action is Save scene "Physics". A scene with the same name is replaced. Incognito Spaces are not saved.
- **Open:** "Open scene: Physics" in the command bar. Its tabs open in the current Space as a tab group named after the scene, the tab you were on is selected, the split view and panel come back, and each tab scrolls to where it was when it first loads. Nothing already open is closed.
- **Delete:** "Delete scene: Physics" in the command bar.
- `src/shared/scenes.ts` (pure), stored in kv (`scenes`) by `core.scenes` / `setScenes`; `saveScene` / `openScene` in `browserWindow.ts`; palette actions `saveScene` / `openScene` / `deleteScene`.
- Not built: a list of scenes in Settings, renaming, pinned sites and locked tabs keep their place rather than being duplicated specially (they are saved as plain tabs).
- Tests: `scenes.test.ts`, `scenes.spec.ts`.

## Tabs that age (2026-12-11)

First of six ideas the owner picked (trail map, tabs that age, paper mode, live clippings, scenes, calendar Spaces).

- A tab you have not been on for a while fades and narrows in the top bar and fades in the sidebar list. It starts after `tabs.fadeAfterDays` (default 2) and is fully faded at four times that. The pointer brings it back to full; going to it makes it fresh. Nothing is closed. The tab you are on, locked tabs and tabs playing sound never fade.
- Pure `tabAge()` in `src/shared/tabStrip.ts` (from `lastFocusedAt`); `--age` and class `aged` on `.ts-tab` and `.sb-row`.
- Settings v38: `tabs.fadeIdle` (on) and `tabs.fadeAfterDays`, both in Settings, Tabs.
- Tests: `tabStrip.test.ts`, `tabStrip.spec.ts`.

## Tab selection: copy the links of all selected tabs (2026-12-06)

- Right-click one of several selected tabs (Shift-click or Cmd-click, in the top bar or the sidebar list): "Copy links of these N tabs" puts every selected tab's address on the clipboard, one per line, in the order shown. Subpages and locked tabs in the selection are included. The selection stays.
- `copyPickedLinks` / `pickedOf` in `src/renderer/src/chrome/tabSelection.ts`, through the existing `clipboard:writeText` channel.
- Known gap: the selection menu only appears when at least two selected tabs can go into a group, so a selection of one tab plus its subpages still gets the single-tab menu.
- Tests: both cases in `tabSelect.spec.ts` (the clipboard is put back afterwards).

## Right panel: the open site stays open when the panel hides (2026-12-05)

Owner: after opening Spotify in the right panel and moving away, coming back showed only the icon rail and needed another click on the icon.

- When the floating panel hides, the site that was open is no longer closed to the rail (`layoutPanelInner` in `browserWindow.ts`; the `panelJustHid` flag is gone). The next hover on the edge shows that site again at its size.
- To get the rail alone, click the open site's icon (unchanged).
- `nowPlayingPill.spec.ts` updated: after hide and reveal the site is open and visible; closing it leaves the rail with its controls.

## Tab bar: pinned sites are in the bar (2026-12-05)

Owner uses the pinned sites (Favorites) all the time and wanted them where the eye already is.

- The pinned sites are a group at the start of the top bar: a chip with a pin, their count and an arrow (`strip-pins-toggle`). The arrow points right while they are folded away (the default) and left while they show. Click it to show each site's icon (`Pin` in `TabStrip.tsx`, `strip-pin`); click it again to fold them away. Open or folded is remembered (`localStorage`, `lumen.strip.pinsOpen`).
- Folding the group away closes nothing: a pinned site you opened stays open, and while you are on it its icon stays in the bar as the active tab.
- The group sits outside the scrolling row, so it stays in view however many tabs there are; with very many pins the icons take at most 45% of the bar and scroll among themselves.
- Click opens the site (or goes to its tab); the one you are on is the active tab, joined to the page like any other. A site with no tab yet is a little dimmer. Unread count as a badge, a dot while it plays.
- Right-click: Back to its home page, Open in split view, Unpin. Reordering and adding still happen in the sidebar grid.
- The sidebar grid is unchanged. Private Spaces have no pinned sites, so nothing shows there.
- Test: `tests/e2e/stripPins.spec.ts`. Gallery: the top tab bar entry shows three pins.

## Look and feel: tabs that move, the active tab joined to the page, Space switch as a colour wash (2026-12-05)

Owner picked these three from a list of look-and-feel ideas.

- **Tabs that move.** A tab (or group chip) that appears grows in from nothing; a closed one stays drawn while it shrinks away; the rest follow because the row is a flex row. Collapsing a group folds its tabs away the same way. Dragging a tab to a new place slides the others to theirs. Nothing animates on the first paint or on a Space switch. `src/renderer/src/chrome/tabstrip/motion.ts` (`useStripMotion`, `useMotionProps`), pure helpers `departed` / `withLeaving` in `src/shared/tabStrip.ts`. A leaving tab is `data-testid="strip-ghost"`, takes no clicks, and is dropped on its `animationend`. Reduced motion: no leaving tabs are kept.
- **Active tab joined to the page card.** The active tab is taller, square at the foot, sits one pixel over the card's top edge and has an outward curve each side (`.ts-flare`), so tab and page read as one surface. The bar is 1px taller with a -1px margin, so the card and main's `contentRect` do not move. Not in split view (no single card under the bar). A grouped active tab carries its colour line at the top.
- **Space switch as a colour wash.** `--space-tint` is registered as a colour (`@property` in `tokens.css`) and `.shell` transitions it over `--dur-swipe`, so the Nebula gradient and every tint cross-fade to the new Space's colour. The tab bar's list is keyed by Space and fades in from the side the new Space is on.
- Tests: `tabStrip.test.ts` (leaving order), `tabStrip.spec.ts` (grow in, ghost, joined geometry, Space switch). Tests that click the bar with real input wait for it to be still.
- Not verified by eye: the animations themselves in motion (the tests check classes, geometry and that they end); the wash on the owner's real Spaces.

## Tab bar: a tab and the tabs opened from it are a group (2026-12-04)

- Owner's request: anything indented in the sidebar (a tab's subpages) is shown in the top bar as a group, like Chrome's tab groups. A loose tab with subpages now gets a chip (a coloured dot) followed by the tab and its subpages, all underlined in that colour. Nobody has to make the group; it is not a folder and nothing is stored.
- Click the chip to collapse it: the bar then shows the chip alone with the tab's name and the count. That is the same state as collapsing the subpages in the sidebar (`tab.collapsed`). Right-click the chip: Collapse / Expand, Close these N tabs.
- The colour is one of the group colours, picked from the tab's id so it stays the same (`familyColor`).
- Inside a real tab group or folder, and under a locked tab, subpages keep the earlier drawing (hook arrow): no group inside a group.
- `StripFamily` entry and `family` flag in `src/shared/tabStrip.ts`; `FamilyChip` in `TabStrip.tsx`. Tests: `tabStrip.test.ts`, `tabStrip.spec.ts` (real click on the chip), `sidebarExtras.spec.ts` updated.

## Tab selection works in the sidebar list too (2026-12-04)

- Owner's report: Shift-clicking tabs to select a run did nothing. The selection existed only in the top tab bar; with the sidebar listing the tabs (`tabs.layout: 'vertical'`, the owner's setting) a Shift-click or ⌘-click on a sidebar row was an ordinary click.
- The sidebar's rows now select the same way (⌘-click or Shift-click: every row from the last selected one, or the tab you are on, to the clicked one), and the right-click menu on a selected row offers New tab group / New folder with these N tabs, Move to group or folder, Close these N tabs, Clear selection.
- One selection for both places: `src/renderer/src/chrome/tabSelection.ts` (a small store); a run picked in the sidebar shows in the tab bar and the other way round. `rangeOfIds` in `src/shared/tabStrip.ts`.
- A ⌘-click or Shift-click never starts a drag (bar and sidebar), so a hand that moves a few pixels does not lose the click.
- `tabSelect.spec.ts` now drives real mouse input (`sendInputEvent`), not synthetic DOM events, and has a sidebar case. Seen twice and not reproduced in 25 further runs: the bar test's Shift-click after a plain click selected nothing on the first run after a build.

## Select several tabs in the tab bar and group them (2026-12-04)

- ⌘-click (or Shift-click) a tab in the top bar: every tab from the last selected one (or the tab you are on) to the clicked one is selected, and ⌘-clicking further extends it. Selected tabs wear the accent; Esc or a plain click clears.
- Right-click any selected tab: **New tab group with these N tabs**, **New folder with these N tabs**, Move to group or folder, Close these N tabs, Clear selection. Locked tabs and subpages in the range are left out of the grouping (subpages follow their parent).
- `rangeSelection` / `groupable` (`src/shared/tabStrip.ts`); tests: `tabStrip.test.ts`, `tabSelect.spec.ts`.

## "Up next" removed (2026-12-04)

- Owner's request: the sidebar's Up next (calendar) section is gone, with everything behind it: the `sidebar.calendar` setting (settings v37; a saved value is ignored), IPC `calendar:next`, the `lumen-calendar` helper and its build step, and the calendar usage strings in Info.plist. Lumen never asks for calendar access. Continue, Now playing and On this page stay.

## Tab bar: readable tabs that scroll; linked tabs redrawn (2026-12-04)

- Owner did not like the first drawing of linked tabs (squashed, square, sitting lower, titles cut to one letter). A linked tab is now an ordinary rounded tab that starts with a hook arrow and is tied to the tab before it by a short line across the gap.
- Tabs no longer shrink below a readable width: with many tabs the bar scrolls sideways (trackpad or wheel; the active tab is kept in view). New tab (+) sits outside the scrolling part so it is always reachable. A split-view pane is marked with an accent edge.

## Sidebar extras, split view as boxes, Back in the sidebar, subpages in the tab bar (2026-12-04)

- **Sidebar sections** (when the sidebar is not listing tabs), each collapsible:
  - **Up next**: your next calendar events with when they start ("in 25 min"). Off until you click Turn on (`sidebar.calendar`, settings v36); macOS then asks for calendar access. Read on this Mac by a small helper (`native/lumen-calendar.swift`, EventKit, so it sees whatever Calendar syncs, Google included), built by `scripts/build-native.mjs` into `Resources/bin`. UNVERIFIED on the owner's Mac: the helper compiles, but it has never been run (running it raises the permission prompt). Tests never run it.
  - **Continue**: the three most recent pages that are not open now.
  - **Now playing**: whatever is playing, in a tab or a right-panel site: artwork, title, previous / play-pause / next; clicking it goes to the source. IPC `media:control`.
  - **On this page**: the page's visible h1–h3 headings; click one to scroll there. Read on demand in an isolated world (1007); nothing stored.
- **Split view makes boxes.** Two panes sit side by side; a third goes across the bottom; four make a 2 x 2 grid; five = 3 + 2, and so on (before, panes stayed in one row until they no longer fit). `gridRows` (`src/main/split/layout.ts`).
- **Locked tabs and Favorites in split view.** A Favorite's menu has "Open in split view"; tabs in the top bar have it too (locked ones included); `openInSplit` may pick a locked tab as the partner.
- **Back and Forward** in the sidebar's top bar, after the sidebar toggle.
- **Subpages in the tab bar.** A tab opened from a link in another is drawn joined to it: a hook arrow, slightly shorter, square where they meet, the last one rounding the run off. A dot marks tabs that are panes of the split view.
- **Tab groups and folders are separate choices** in the menus: "New tab group with this tab" and "New folder with this tab" (tab bar and sidebar), and "Move to group or folder" labels each as group or folder. The Folders header and its hint always show in the sidebar's folder mode.
- Tests: `sidebarExtras.test.ts`, `sidebarExtras.spec.ts`, `layout.test.ts` (rows), updated `favorites.spec.ts` / `sidebar-ui.spec.ts`. Gallery: the four sections.

## The tab bar is always there; the button only adds tabs to the sidebar (2026-12-04)

- Owner's correction: the bar across the top exists all the time. `tabs.layout` no longer shows or hides it; it decides what the sidebar shows beside it: **Tabs too** ('vertical': the full list, folders expanding in place) or **Favorites and folders** ('horizontal': a folder clicked there opens in the bar). The buttons (sidebar top bar, first button of the tab bar, ⌥⌘B) now read "List tabs in the sidebar too" and show as pressed when they are listed. `tabBarHeight` is always `TAB_STRIP_PX`.
- **Tabs have a shape**: each tab is a soft rounded piece (faint fill and edge, the card radius), the active one raised on the surface colour, so neighbours are easy to tell apart.
- View → **Window Style: Classic / Nebula** (⌃⌘B), also in ⌘T.
- Space editor: its Save row stays on screen in a short window (the colour wheel made it taller) and the footer wraps in a narrow sidebar instead of cutting off Save.
- Tests updated for the page starting 40px lower (`settings-audit-appearance`, `tabStrip.spec.ts`).

## Colour wheel for Spaces; Nebula is a colour gradient; History in the rail; rail corners (2026-12-04)

- **Nebula no longer shows the desktop.** The owner tried the see-through version and chose no blur: macOS only offers one strong, fixed blur, so a wallpaper never looked like the reference image. Nebula now colours the window frame and sidebar with the Space's colour as a soft diagonal gradient over the solid background. New setting **Colour strength** (`appearance.colorStrength`, settings v35). Dark mode takes less colour so light text keeps its contrast.
- **Colour wheel in the Space editor** (as in Arc's theme picker): hue around the wheel, vividness from the centre out, at one lightness so every pick works as a background. Drag the dot or use the arrow keys; on an existing Space the colour applies when you let go. The eight swatches and the hex box stay. `ColorWheel`, `src/shared/colorWheel.ts`.
- **History in the right rail**: a new built-in tool beside Notes and Read Later. Recent pages grouped by day, a search box (the existing history search), click to open in a new tab. Private Spaces are never recorded. `HISTORY_PANEL_ID`, `HistoryRepo.recent`, IPC `panel:historyQuery` / `panel:historyOpen`.
- **Rail corners** now use the page card's radius (they used the larger dialog radius, so the rail's curve did not match the page beside it or the native view's own corner).
- `scripts/demo-round9.mjs` opens a throwaway profile with sample tabs, a group, folders and Nebula (local pages only) to try all of this without touching real data.
- Tests: `colorWheel.test.ts`, `historyDay.test.ts`, `panelHost.test.ts` (History tool).

## Nebula window style; Google Lens for images (2026-12-04)

- **Window style: Nebula** (`appearance.style`: 'classic' = unchanged, 'nebula' = new; settings v34; Settings → Appearance → Window style). The window frame and sidebar turn translucent: the desktop shows through, blurred by macOS, with the Space colour washing down from the top. Favorites tiles and the address pill become glassy, an open folder reads as one soft panel with its colour on the edge (as in the Zen "Nebula" theme the owner referenced), and the floating sidebar is glassier too. Secondary and tertiary text are stepped closer to the main text colour, because what is behind the window is unknown. Tokens only (`:root[data-style='nebula']` in `tokens.css`); Linux stays solid (no system blur). Not measurable by the gallery's contrast readout: contrast depends on the wallpaper.
- **Search Image with Google Lens** in an image's right-click menu (images with a public web address): opens `lens.google.com/uploadbyurl` in a new tab; Google fetches the image itself. `lensUrl` (`src/main/pageMenu.ts`). Not built: Chrome's drag-to-select-a-region Lens (needs a screenshot upload to a private Google endpoint).

## Tabs across the top, tab groups, folders that open in the tab bar (2026-12-04)

- **A second tab layout** (`tabs.layout`: 'vertical' = as before, 'horizontal' = new; settings v33). With tabs across the top, a tab bar sits above the page card: locked tabs as icons, then the Space's tabs. Switch with the new button in the sidebar's top bar, the first button of the tab bar, View → "Tabs: In the Sidebar / Across the Top" (⌥⌘B), ⌘T, or Settings → Tabs.
- **The sidebar then keeps what persists**: Favorites tiles, locked tabs, and a scrolling **Folders** list. Loose tabs and tab groups are only in the bar.
- **Folders open in the bar.** Click a folder in the sidebar and its tabs appear in the tab bar as a group (a chip with the folder's name, then its tabs, underlined in its colour); click it again, or its chip, to take it out of the bar. The tabs stay in the folder either way. With tabs in the sidebar, a folder expands inline as before.
- **Tab groups that are not folders.** Right-click a tab → "Add to new group" (or "Add to group"). A group is a coloured chip followed by its tabs; click the chip to collapse or expand it. Right-click the chip: Rename, Colour, New tab in group, Ungroup, Close group, **Save as folder** (it then also lives in the sidebar). Groups may stay unnamed (a coloured dot). In the sidebar layout a group shows as a coloured folder.
- Drag a tab in the bar to reorder it, or onto a group's tabs to put it in that group. Middle-click closes. The blank end of the bar moves the window.
- How it is built: a group is a `Folder` with `group: true` and a `color` (DB migration 15: `folders.grp`, `folders.color`), so membership, order, collapse, persistence and smart rules are shared with folders. `buildStrip` / `dropMove` / `savedFolders` (`src/shared/tabStrip.ts`) are pure. `TAB_STRIP_PX` (`--tabstrip-height`) is added to main's `contentRect`, so overlays, split view, find and Peek follow. `TabStrip` (`src/renderer/src/chrome/tabstrip/`), IPC `folder:setStyle`, command `tabs.toggleLayout`.
- Tests: `tabStrip.test.ts`, `folders.test.ts` (groups), `db.test.ts`, `layoutTokens.test.ts`, `tabStrip.spec.ts`. Gallery: the tab bar.
- Not done yet: dragging a group chip to move the whole group; dragging tabs between the bar and the sidebar.

## Right panel is an icon rail; now playing lives in it (2026-12-04)

- **Icon rail (Vivaldi-style).** Moving to the window edge now shows only a slim rail of icons (52px): Lumen's tools first (Claude, Notes, Read Later), a divider, your sites, then Add. Click an icon to open that site beside the rail; click it again (or the header's Close) to go back to the rail. When the panel hides, the next hover shows the rail alone again; whatever was playing keeps playing. A site picked by a shortcut or command while hidden opens with the reveal. Pinned: only the rail is docked until a site is open.
- **Header for the open site:** title, Back, Forward, Home (the site's own address), Reload, More, Expand, Close. IPC `panel:nav`, `panel:close`.
- **Now playing in the rail** replaces the floating pill (owner: the pill's buttons did nothing): artwork (click to open the site), previous, play / pause, next at the foot of the rail, and a dot on the playing site's icon. A site that pauses stays there as "paused" so Play is one click away. The setting `nowPlaying.pill` now switches this block ("Now playing in the rail").
- **Play / pause / next / previous now work on Spotify and YouTube Music.** Their audio is not an element in the page, so "pause the page's media" did nothing; Lumen now clicks the site's own player button from the media preload's isolated world (`src/shared/mediaSiteButtons.ts`). UNVERIFIED against the live sites (tests cannot sign in): the selectors are the sites' current ones.
- **Unread badges on rail icons**, read from each loaded site's page title, as on Favorites tiles.
- `PanelHost.isOpen` / `close()`, `PanelUiState.open` / `side` / `badges`, `railFrameRect`, `webRectFor(frame, side)`, `PANEL_RAIL_WIDTH` (`--panel-rail`). The edge machine's "inside" depth follows the rail while no site is open (negative lead).
- Tests: `panelHost.test.ts` (rail open/close, form from the bare rail, navigation, badges, paused state), `presets.test.ts`, `shapeAndNext.test.ts`, `nowPlayingPill.spec.ts` (rewritten for the rail), panel specs updated to pick a site first.

## Live Favorites tiles (2026-12-04)

- **Unread count.** A tile shows the count its site puts in the tab title: "(3) Inbox", "[5] Chat", Gmail's "Inbox (12) - …". Over 99 reads "99+". A number in the middle of a title is only taken in the Gmail shape and below 1000, so "Paper (2021) - Journal" is not a count. `unreadFromTitle` (`src/shared/favorites.ts`), `FavoriteView.badge`.
- **Loading.** The tile's icon fades in and out while its page loads (`loading` was already sent and never drawn). Still under reduced motion.
- **Play / pause.** When a favorite's tab is playing or paused (Media Session, or simply audible), the corner mark is a button: it shows the state at rest (speaker / paused) and the action on hover; clicking toggles the tab's media without switching to it. The tooltip adds the track ("Music · Playing: Clair de Lune · Debussy"). `FavoriteView.media`, `NowPlayingHub.of`, IPC `favorites:media`, `toggleFavoriteMedia`.
- Tests: `favoriteLive.test.ts`, `favoritesLive.spec.ts` (local server only). Gallery: a row of live tiles (light + dark).

## Smart folder suggestions (2026-12-04)

- When a site reaches three or more loose tabs in the current Space (top-level tabs: not in a folder, not a subpage, not locked, not a Favorite, not snoozed), a toast offers "Group 4 github.com tabs into a folder?" with **Create folder** / **Not now**. Create folder makes a smart folder named after the site (rename it as you like), moves those tabs in, and from then on new tabs from that site file themselves there (the existing smart-folder rule).
- Calm by design: tabs that were already open at launch are never a reason to ask, only a tab that joins later is; one offer at a time; the offer waits for an answer and is withdrawn if its tabs go away; "Not now" is remembered per Space + site (kv `folder_suggest_declined`); never in a private Space; a site a smart folder already covers is never offered.
- Setting: **Suggest folders** (`sidebar.suggestFolders`, on by default; settings v32).
- `folderSuggestions` / `nextFolderSuggestion` (`src/shared/smartFolders.ts`), `AppCore.checkFolderSuggestion` / `acceptFolderSuggestion`, toast kind `folderSuggest`, IPC `folder:fromSuggestion`. Tests: `folderSuggest.test.ts`, `folderSuggest.spec.ts` (local server only). Gallery: the toast.

## ⌘T finds text inside open pages (2026-12-04)

- Typing three or more characters in ⌘T also searches the visible text of the pages you have open. Matches appear in a new section, **In open pages**, right after Tabs: the tab's title, and a one-line excerpt with the match in bold. Enter switches to that tab and opens the find bar on the text, so it is highlighted on the page.
- Nothing is stored or indexed: each loaded tab is asked at that moment, in its own isolated world (`PAGE_SEARCH_WORLD` 1006), and returns only ~130 characters around the first match. Private Spaces, Lumen's own pages, and tabs that are not loaded are never asked; a page that takes over 300 ms is skipped. Local results still rank in the renderer first, so typing stays as fast as before (the request is debounced with suggestions and dropped when stale).
- A tab already listed under Tabs (title or address matched) is not repeated. Up to 8 rows, front tab first, then most recently used.
- Setting: **Search inside open pages** (`palette.searchPageText`, on by default; settings v31).
- `src/shared/pageSearch.ts`, `BrowserWindowController.searchPageText`, IPC `palette:content`, palette action `findInTab`, `mergePageContent` (`PaletteHost.tsx`). Tests: `pageSearch.test.ts`, `palettePageText.spec.ts` (local server only). Gallery: palette "In open pages" row.

## Right panel: camera and microphone prompts, a More button, self-repair (2026-12-04)

- **Camera and microphone for right-panel sites.** A site in the right panel (Claude, Spotify, a site you added) that asked for the camera, microphone, notifications or location was refused silently. It now gets the same Allow / Block card as a tab, drawn over the panel, and a floating panel stays open until you answer. Remembered choices work as for tabs.
- **More button (three dots) in the panel strip**, beside Reload: opens the site's menu (Reload, Open as tab, Rename, Remove, Move). New item **Camera and microphone…** shows the card for that site without waiting for the site to ask; Allow or Block is saved for the site (Esc saves nothing). `PermissionManager.askSite`, `askSiteMedia` (`sessions.ts`), `PermissionPromptPayload.manual`.
- **macOS access is requested when a site is allowed** (`askSystemMedia`): after Allow in Lumen, macOS is asked for the camera / microphone if it has never been asked, so the first use is not a silent failure. Skipped under `LUMEN_TEST`; tests run with Chromium's fake devices (`use-fake-device-for-media-stream`).
- **The panel checks that it really drew.** After a reveal settles, the strip and the active page are compared with what should be on screen (visible, bounds, and a paint check against the chrome view); a mismatch re-runs the layout and repaints (`verifyPanelShown`, `PanelHost.shown` / `heal`). Trace events `panel-select`, `panel-verify`, `panel-heal`.
- **Fixed: clicking a site while the Add / Rename form was open showed nothing** (`PanelHost.select` now closes the form). **Fixed: the floating panel could slide away under an open form or right-click menu** (edge holds `panel-form` / `panel-menu`); clicking the page beside the panel closes the form.
- Tests: `panelHost.test.ts`, `permissions.test.ts` (panel page prompts, `askSite`), `panelPermission.spec.ts`, `panelHeal.spec.ts`.

## Auto-archive and idle tab sleep removed (2026-11-21)

- Owner's request: tabs are never taken away or unloaded by a timer. Removed the auto-archiver (12 h idle sweep, the launch-time pass, the "N tabs archived" timer toast path) and the idle discard sweep that put background tabs to sleep after 30 min. Settings removed: `tabs.discardAfterMin`, `archive.enabled`, `archive.afterHours`, `archive.exemptAudible`, `archive.countClosedTime` (old saved values are ignored on load). Deleted `src/main/views/suspend.ts`, `selectTabsToArchive`, `adjustForClosedTime`, `AppCore.runArchive` / `archiveOnLaunch`, `CoreOptions.liveInfo`.
- Kept: the Archive itself (tabs closed with Done, ⌘⇧T restore, ⌘T search) and `archive.keepDays`. Tabs not yet opened since launch still load on first visit (lazy restore), and Done on a Favorite still unloads it; both are user-driven.
- Tests: `settings.test.ts` (old settings still load), `settings-audit-behavior.spec.ts` (a 100 h idle tab stays open and live), `phase2.spec.ts` (a 13 h idle tab survives a relaunch).

## Right-panel sites recover from crashes and failed loads (2026-11-20)

- A right-panel site (Spotify, Claude, an added site) whose renderer died, or whose page failed to load, stayed blank until Lumen restarted: panel pages had no crash recovery and load errors were swallowed. Now a dead page is loaded again (rate-limited, like the chrome and the panel strip) and a failed main-frame load is retried (3 a minute, 1.5 s apart). With `LUMEN_EDGE_TRACE=1` the trace records `panel-create`, `panel-crash`, `panel-hung` and `panel-fail-load`. `src/main/panels/electronViews.ts`; `panelRecover.spec.ts` (local server only).

## Right panel opens when the window stops short of the screen edge (2026-11-18)

- The right panel never opened by hover: the window's right edge sat 28px short of the screen edge, and a cursor past the window only counted as "at the edge" within 24px, so the mouse resting against the screen edge was ignored (edge trace: `cursor: null`). Now a gap of up to 64px between the window and the display edge counts entirely as the edge (both sides); wider gaps keep the 24px overshoot. `edgeCursor` / `EDGE_SCREEN_GAP_MAX_PX` in `src/shared/layout.ts`; `edgeCursor.test.ts`.

## Right-panel sites reload (2026-11-18)

- Each right-panel site (Spotify, YouTube Music, a site you added, Claude) can be reloaded: a reload button in the panel strip (beside Expand), "Reload" at the top of a site's right-click menu, and ⌘R / ⇧⌘R while the panel page has focus (the tab beside it is left alone). Notes and Read Later have no page and no button. `PanelHost.reload`, `PanelViewHandle.reload`, IPC `panel:reload`. Tests: `panelHost.test.ts` (reload), `panelReload.spec.ts` (button, menu, focused ⌘R).

## ⇧⌘V pastes as plain text (2026-11-16)

- ⇧⌘V now pastes without formatting, as in Chrome and Vivaldi (Electron only bound Paste and Match Style to ⌥⇧⌘V, so ⇧⌘V did nothing). ⌥⇧⌘V still works (hidden Edit menu item). `pastePlain.spec.ts` checks the menu wiring; tests never touch the real clipboard.

## Page tools no longer closes the floating sidebar; floating sidebar holds work (2026-11-16)

- Opening ⋯ from the floating (auto-hide) sidebar replaced the sidebar with the card (one overlay at a time), so the sidebar vanished and the card floated alone. The card now opens inside the sidebar's own overlay: the overlay widens to the window while the card is open (the sidebar card stays exactly in place), and the card holds the sidebar open; Esc / click-away closes the card and the sidebar hides normally afterwards. `pagetools:inline` event, `pagetools:close`; docked sidebar unchanged.
- Root cause found on the way: the floating sidebar rendered nothing until the first state arrived, so its edge-hold hook (menus, typing, renames, drags keep it revealed) attached to nothing and never retried. Its root now always renders.
- The empty address pill's placeholder is no longer cut off by the room reserved for the buttons.
- `pageTools.spec.ts`: floating case (not replaced, same sidebar box, holds while the pointer leaves, closes cleanly).

## Translate pages; page tools by the address (2026-11-16)

- **Translate** (⌥⌘T, palette, the page tools card, or the Translate button that appears in the address pill when a page declares a language none of yours share, e.g. `<html lang="fr">` with macOS set to English): the page is shown through Google Translate's web view (`example-com.translate.goog/…?_x_tr_tl=en`), into your first macOS language; links stay translated; press again (or the pill's highlighted button) for the original. The pill shows the original site's name while translated. Google fetches the page itself, so content behind a sign-in on that site is not translated, and local/private-network pages explain they can't be. `src/shared/translate.ts` (pure, `translate.test.ts`); the page language is read in an isolated world after each load (`TabRuntime.translateFrom`).
- **Page tools** (the ⋯ at the end of the address pill, or ⌥⌘P), like Arc's and Vivaldi's page menus: the site with Copy link and Site settings; Translate / Find / Ask Claude / Read Later tiles; Zoom − 100% + (click the percentage to reset); your extensions (click to open one's popup), "Add this extension to Lumen" when you're on its Chrome Web Store page (permission card, then install), Chrome Web Store and Manage links; Mute Tab, Print, Save Page As, Downloads, View Page Source, Developer Tools, Settings with their shortcuts. Overlay kind `pageTools`, IPC `pagetools:open` / `pagetools:zoom`; `src/renderer/src/overlay/PageTools.tsx`.
- Shortcuts can now use Home, End, Page Up and Page Down.
- Fixes: ⌘F right after launch (or after an overlay reload) opened the find bar and closed it at once; it is shown again now (`overlayReload.spec.ts`). Under LUMEN_TEST the owner's real mouse is ignored unless a spec opts in (`LUMEN_TEST_REAL_CURSOR`, edge.spec), so a resting mouse near the test window no longer primes the overlay mid-test; smoke pins its cursor at once.
- Tests: `pageTools.spec.ts` (translate offer, translate/original navigation captured without loading Google, the card's zoom/mute/extensions/commands, ⌥⌘P), gallery Page tools section and pill states.

## Sidebar glitch fixed; right-click menus, fullscreen video, page-first ⌘F; My notes; remove panel sites (2026-11-13)

- **Sidebar "glitchy when opening"** (from the owner's edge trace): coming back to the edge while the sidebar was still sliding shut reopened it for ~60ms, then the old close shut it under the cursor. Cause: the edge trace itself. Its `edges` line serialised the exit state, which holds a Node timer (circular): `JSON.stringify` threw inside `onEdgesChanged` and aborted the re-reveal. Only with `LUMEN_EDGE_TRACE=1`, which the install routine always launches with. The trace logs the exit's seq now, and the trace sink can no longer throw. `sidebarReopen.spec.ts` (runs with the trace on; failed before the fix).
- **Sidebar "opens immediately and too quickly"**: the trace showed those reveals were slow drifts (0.1-1 px/ms) 20-32px from the edge while working near the page's left. Real reaches measured 2.5-33 px/ms. New `edges.approachFlickPxPerMs` (default 1.5, Settings → Sidebars "Approach zone speed"): the speed needed to reveal from the approach zone; slower movement opens it only in the edge strip. Settings v30. Unit tests for both cases. A re-reveal while the sidebar is still shown no longer logs as "blocked".
- **⌘F on Google Docs** (and other web apps with their own find): ⌘F, ⌘G, ⇧⌘G, ⌘P and ⇧⌘C now reach the page first, as in Chrome. A page that takes the key (Docs draws text on a canvas and opens its own find box; it prints its own way; ⇧⌘C is its word count) keeps it; otherwise the macOS Menu runs Lumen's command. `PAGE_FIRST_COMMANDS` in `src/main/shortcuts.ts` (tab and panel pages only; Lumen UI unchanged). Verified with real keystrokes: `findPageFirst.spec.ts` (opt-in, `LUMEN_E2E_REAL_KEYS=1`).
- **Right-click menu on web pages** (there was none): Chrome's items. Links: Open in New Tab (background) / Split View / Incognito Tab, Download Linked File, Copy Link Address. Images: Open, Download, Copy Image, Copy Image Address. Video/audio: Open, Download, Copy Address. Selection: Copy, Search <engine> for "…", Look Up. Text fields: spelling suggestions + Add to Dictionary, Undo / Redo / Cut / Copy / Paste / Paste and Match Style / Select All. Page: Back / Forward / Reload, Save Page As…, Print…, Ask Claude About This Page, View Page Source. Inspect always. `src/main/pageMenu.ts` (pure, `pageMenu.test.ts`); native menus gain separators (`MenuSpec.separator`).
- **Fullscreen video** fills the whole window edge to edge, above the sidebar, panel and overlay (it stayed an inset card, beside a docked sidebar); the edge doesn't open the sidebar over it; switching tabs leaves fullscreen.
- **New commands**: Save Page As… (⇧⌘S; ⌘S is the sidebar), View Page Source (⌥⌘U), Stop Loading (⌘.), New Note (⇧⌘E). Edit menu: Paste and Match Style, Delete.
- **My notes** (Notes panel → "My notes"; "This page" is the old page notes): notes of your own, not tied to a page. ⇧⌘E opens the panel on a fresh note; typing saves; the first line is the title; search; delete; a note left empty is dropped when you leave it. DB migration 14 (`notes`). Panel channels `panel:notesView` / `myNote*` / `myNotesQuery`.
- **Remove a right-panel site**: hover a site's icon in the panel strip for a remove button (right-click → Remove still works). A toast "Removed “News” from the panel · Undo" puts it back where it was (`panel:restore`, toast kind `panelRemoved`). Built-in panels (Notes, Claude, Read Later) have no remove button.
- Test fixes: the palette perf test times index building best-of-3 (it failed under the parallel suite's load).
- Tests: `sidebarReopen.spec.ts`, `commonFeatures.spec.ts` (right-click menus, view source, fullscreen, panel remove + Undo), `myNotes.spec.ts`, `findPageFirst.spec.ts` (opt-in); unit `pageMenu.test.ts`, edge approach-speed tests, dispatcher page-first tests, panel restore, notes helpers, DB migration 14.

## ⌘F find in page; the Now Playing pill is for the right panel only (2026-11-07)

- **Find in page** (there was none): ⌘F opens a bar at the page's top-right; typing searches with a live "2 of 7" count, Enter / ⇧Enter or ⌘G / ⇧⌘G step through matches, Esc closes (the found text stays selected). ⌘F again selects the remembered query; switching tabs closes the bar; the floating sidebar still opens over it. Commands `find.open` / `find.next` / `find.prev` (Edit menu, palette), overlay kind `find`, IPC `find:query` / `find:close`, events `find:state` / `find:result`. `findInPage.spec.ts`.
- **Now Playing pill**: shows only for media playing in the right panel (music, web panels), never for sound from a tab. `NowPlayingHub.current(kind)`; `nowPlayingPill.spec.ts` adds a tab-audio case.

## Space colours, smart folders, rail peek (2026-11-07)

- **Space colours in the sidebar** (`appearance.ambientSpaces`, on; Settings → Appearance): a soft glow of the Space's colour from the sidebar's top corner and a fainter one from the bottom (docked and floating). Token `--ambient-strength` (light 16%, dark 22%).
- **Smart folders**: folder menu → "Make smart folder (collect sites)…" → type sites ("arxiv.org, github.com/you, *.edu"). Loose tabs in that Space on a matching page move in now, and new or navigating loose tabs follow (a folder that is "current" because you opened it still wins for new tabs). Locked tabs, subpages, favorites and tabs already in a folder are never moved. Smart folders show a search-folder icon and list their sites in the tooltip; "Stop collecting" makes it plain again. Rules: `src/shared/smartFolders.ts` (site + subdomains, path prefix, wildcard host; never lookalikes). DB migration 13 (`folders.rules`, JSON, re-cleaned on read). IPC `folder:setRules`.
- **Rail peek** (`sidebar.railPeek`, on; Settings → Sidebars): hold ⌘ while hovering a Space's rail icon to see its tabs over the column without switching; move into the list and click a tab to go there; leaving or Esc ends it.
- Tests: `smartFolders.test.ts`, folder model + DB round-trip tests, e2e `smartFolder.spec.ts`, `railPeek.spec.ts`. `sidebar-ui.spec.ts` follows the "Password manager extension" label.

## Auto picture in picture; sleeping tabs look asleep (2026-11-07)

- **Auto picture in picture** (`tabs.autoPictureInPicture`, on by default; Settings → Tabs): switching away from a tab whose video plays with sound pops the video into a floating window; returning to the tab puts it back. Muted/background videos and videos showing in split view are left alone; a popped-out tab never goes to sleep. Runs in an isolated world with the switch as the user gesture. `autoPip.spec.ts`.
- **Tab sleep** was already built (`tabs.discardAfterMin`, 30 min, Settings → Tabs "Put idle tabs to sleep"): a sleeping tab's icon now fades and greys along with its title.

## Right panel: page Notes and Claude (2026-11-07)

- **Notes** (built-in panel, after your panels): a scratchpad for the page you're on, saved as you type (one note per page: origin + path + meaningful query; tracking params and #fragments ignored), then "Other notes" (click opens the page, x deletes). Off in Incognito. DB migration 12 (`page_notes`). `src/shared/notes.ts`, `src/renderer/src/panel/Notes.tsx`.
- **Claude** (built-in web panel: claude.ai in the Personal profile, so its sign-ins apply; never saved with your panels; your own panels are added before it). **Ask Claude About This Page** (⇧⌘K, palette, or the button in the panel strip when Claude is showing) puts the page's text, or just your selection, into Claude's message box (a paste, so long pages become an attachment), ready for your question. Your clipboard is put back afterwards. Tests use a local stand-in page (`LUMEN_TEST_CLAUDE_URL`) and never load claude.ai.
- Tests: `notes.test.ts`, e2e `notesClaude.spec.ts`; `panels.spec.ts` updated for the Claude panel.

## Built-in passwords (no extension or other browser needed) (2026-11-07)

- **Store:** logins table (DB migration 11: `logins`, `login_never`), passwords encrypted with the macOS Keychain via safeStorage; one store for every profile. `src/main/passwords/store.ts`.
- **Fill:** click a sign-in field and a card under it lists that site's accounts (usernames only); pick one and both fields fill. The card never takes typing focus from the page. Only the active tab's main frame, and only the login's own origin (from main's view of the frame URL). `src/preload/autofill.ts` (media preload, isolated world, exposes nothing) + `AutofillController`.
- **Save:** after you sign in, "Save password for <site>?" (or Update) with Save / Never for this site / Not now. Never in Incognito Spaces, never for "Never" sites.
- **Settings → Passwords** (new category; ⇧⌘L opens it when no extension is chosen): import from Vivaldi or Chrome (macOS asks for the browser's Keychain key; never-save sites carry over) or from a CSV export (Chrome, Vivaldi, Safari, Bitwarden, 1Password, Firefox columns; the file can go to the Trash afterwards), search, Show and Copy behind Touch ID (copied passwords leave the clipboard after a minute), add by hand, delete, and the never-save list. Toggles `passwords.autofill`, `passwords.offerToSave`.
- Settings v29 (also adds `tabs.autoPictureInPicture`, `appearance.ambientSpaces`, `sidebar.railPeek` for the next phases).
- Tests: `passwords.test.ts`, `passwordStore.test.ts` (incl. a synthetic Vivaldi Login Data fixture), `autofill.test.ts`, e2e `passwords.spec.ts` (real typing, save, fill, Settings list, CSV import, Incognito). Also fixed `settings-audit-behavior.spec.ts` for the v28 bottom default.

## Closing a tab goes back to the tab you were on (2026-11-07)

- Closing (Done), snoozing or moving away the active tab now shows the tab you were on before it (per-Space visit order, in memory, last 50), skipping tabs that are gone, snoozed or hidden in a collapsed parent or folder. With no such history it falls back to the old rule (below, else above). Previously ⌘T then ⌘W landed on the tab just above the new one. Unit tests in `tabsAsTasks.test.ts`.

## Sidebar no longer gets stuck "open but not shown" (window buttons showing while collapsed) (2026-11-07)

- Cause: when another overlay took the floating sidebar's place (⌘T palette, link preview, extensions menu, a prompt) or it was closed directly, the edge machine still counted it as revealed, especially with the cursor resting where the sidebar had been, or a hold its now-hidden renderer never released (e.g. `space-settings` for 408s in the trace). The window buttons followed that state, and the next trip to the edge did nothing because it was "already open".
- Fix: `EdgeController.dismiss(side, reason)` (clears the reveal and that side's holds; `dismiss` in the edge trace) runs when an overlay replaces the sidebar or the overlay closes while the machine still says floating. The window buttons now show only when the sidebar is really on screen (docked, or the overlay is the sidebar). `sidebarReleased.spec.ts`, unit test in `edge.test.ts`.

## New Incognito Tab (⇧⌘N) (2026-11-07)

- `tab.incognito` ("New Incognito Tab", File menu, palette; keywords private / incognito window): switches to the first private Space, creating one named "Incognito" (lock icon) on first use, and opens the new-tab palette there. Private Spaces use in-memory sessions, are excluded from history/Read Later, and are gone after quit. `incognito.spec.ts`.

## Sidebar: self-check after opening; opens over passing popovers (2026-11-07)

- Investigated "doesn't open while a page loads": the edge trace shows every pointer that reached the edge was answered within ~42ms, a frozen page (2.5s busy loop) and heavy real sites (NYTimes, YouTube) don't delay the decision, the main process never stalled over 26ms during loads, and screen captures 150ms after a reveal show the sidebar drawn. Not reproduced.
- Hardening: 300ms after a reveal main checks the floating sidebar is really on screen (overlay view visible, card `.is-open`); if the renderer missed it, it is shown again (`verify` / `heal` in the edge trace). A passing popover (link preview, site info, extensions menu, drop zones) now gives way to the sidebar instead of silently blocking it (`sidebarOverPopover.spec.ts`).

## The sidebar opens even when Lumen isn't the active app (2026-11-07)

- The edge trace showed every missed open after the overshoot fix happened while another app was in front (e.g. a dozen tries at the left edge 16:43–16:45 right after typing elsewhere). The edge machine no longer requires window focus to reveal or prime; the floating sidebar then opens WITHOUT taking focus from the other app. Verified with the real cursor and Finder frontmost. Unit test updated ("reveals even when Lumen is not the active app").

## Read Later in the right panel; change a Space icon from its header (2026-11-07)

- **Read Later:** ⇧⌘D (`tab.readLater`, "Save to Read Later") or the tab menu saves the page; a toast confirms. The right panel has a built-in **Read Later** panel (bookmark icon, last in the strip; never stored with the user's panels, id `read-later`) drawn by the panel frame itself: saved pages with favicon, title and site, newest at the bottom; click opens it in a new tab, x removes it. Stored in the kv table (`read_later`, max 500, http(s) only); private Spaces are never saved. `src/shared/readLater.ts` (pure, tested), `AppCore.saveReadLater/removeReadLater`, panel channels `panel:readLaterOpen/Remove`, UI `src/renderer/src/panel/ReadLater.tsx` (+ gallery). `readLater.spec.ts`.
- **Space icon:** the icon next to the Space name is now its own button that opens Edit Space with the icon picker (search "atom" etc.); clicking the name still renames.

## New tabs open at the bottom (2026-11-07)

- Owner: "every time I open a new tab, it opens to the top. The tab should open at the bottom." `tabs.newTabPosition` now defaults to `bottom` (settings v28 moves the old default `top` over; a later explicit choice of top in Settings is kept). Applies to the list and to folders. Subpages still sit right under the page that opened them.
- `folderFlow.spec.ts` measures the drag start right before pressing (it was flaky when the list re-rendered).

## Links open as subpages of the page that opened them (2026-11-07)

- Owner: Blackboard opened from myapps.microsoft.com should sit in the folder, below My Apps. Every page a link opens in a new tab (normal click, ⌘-click, `window.open`) is now the opener's subpage: directly under it, or right after it when the opener is itself a subpage, so it stays in the opener's folder. Snoozed openers, Pinned-tile tabs and the Inbox still open a normal tab. Setting: Tabs → "Links open as subpages" (`sidebar.subpagesOnCmdClick`). `linkSubpages.spec.ts`.

## SigmaOS sidebar layout, folders that collect new pages, sidebar opens on overshoot (2026-11-07)

- **Layout matches the owner's SigmaOS screenshots:** one list with no "Locked"/"Tabs" headers (locked pages still first, dim lock on the right); a page with subpages shows ▸ in place of its icon when closed and reads "UARK (3 pages)", and its icon (▾ on hover) when open; subpages and pages in folders are indented with grip dots that are always visible; the list ends with "+ New Page" and a New Folder button; row actions appear on hover only. Top bar: sidebar toggle, Quick Search (whirlwind icon) and Search; Site info and Extensions moved to the footer (the Extensions popover opens upward there).
- **Folders collect new pages:** a folder you just created or opened, or the folder holding the page you're on, is "current" in its Space: new pages (from "+ New Page", ⌘T, links opening new tabs) go into it. Clicking a loose page or closing the folder ends that. `BrowserModel.currentFolder`, `createTab({ intoFolder })`. Dragging a page onto a folder row puts it inside (`folderFlow.spec.ts`). Counts say "pages".
- **Sidebar didn't open on a fast flick:** the owner's window sits 13pt from the screen edge, so a flick overshoots it with no pointer sample near the edge (found in the edge trace at 15:47:18). A cursor up to `EDGE_OVERSHOOT_PX` (24) past the window's side now reads as at that edge, and a leave reads the real cursor at once.

## Native context menus: "Move to Space" opens to the right, always visible; "Copied URL" (2026-11-07)

- **Sidebar context menus are native macOS menus now** (`menu:popup` → `BrowserWindowController.popupMenu`). The HTML menus lived in the chrome view, which sits UNDER the page views when the sidebar is pinned (and in a view as narrow as the card when floating), so a submenu past the sidebar's edge was hidden behind the page: the owner saw "Move to Space" names go left, then not at all. Native menus draw above everything and open submenus to the right. Verified with a real right-click and a screen capture. The interim "widen the floating view" workaround is removed.
- Tests: under `LUMEN_TEST` main keeps the open menu in `w.testMenu` (`pick(path | null)`) instead of popping it up (a native menu would block the main loop); `LUMEN_NATIVE_MENU=1` forces the real one. `nativeMenu.spec.ts`.
- **⇧⌘C (Copy URL)** now confirms with a "Copied URL" toast.
- **Edge trace:** launch with `LUMEN_EDGE_TRACE=1` to record sidebar open/close decisions to `<userData>/edge-trace.log` (diagnosing "sometimes doesn't open / close").

## Pinned sidebar works again; split view up to 8; swipe back/forward; SigmaOS rail (2026-11-07)

- **Pinned sidebar was dead** (owner: "when I pin the sidebar nothing works"): the window-drag region on `.shell` / `.sb-root` swallowed REAL clicks and scrolls on everything inside it, even children marked `no-drag` (synthetic test input bypasses macOS's hit test, so tests stayed green). Reproduced with a copy of the owner's data and real CGEvent clicks: 1/4 Space clicks landed; after the fix 4/4, and the window still drags from blank glass. Drag regions are now empty leaf elements only (page gutters, top-bar blanks, rail blanks). `dragRegions.spec.ts` fails if any interactive element sits inside a drag region.
- **Split view:** up to **8** tabs (was 4). They stay side by side while they fit and wrap into two rows otherwise (`gridRows` / `placePanes` in `src/main/split/layout.ts`); column gutters resize within a row, a row gutter resizes the rows (`SplitLayout.rowSize`). Gutters take the pointer (they were inside the drag region). Dragging a sidebar tab onto the page's left/right edge adds it to the split. `splitGrid.spec.ts`.
- **Two-finger swipe back / forward on pages:** fingers right = back, left = forward (Safari/Chrome). The page slides with the fingers and a round arrow shows in the uncovered strip, filling in once letting go would navigate. Ignored when the page itself can scroll sideways at the pointer (carousels, wide tables, maps that handle the wheel). Pure model `src/shared/navSwipe.ts` (reuses the Space-swipe model), passive listener in the media preload, channel `lumen:nav-swipe`. Setting: Tabs → "Swipe to go back and forward". Verified with real trackpad events. `swipeNav.spec.ts`.
- **SigmaOS-style rail** (owner's screenshots): Spaces show monochrome line icons on a square tinted with the Space colour (settings v27; circles remain an option); the hover label is a pill pointing at the button with shortcut key chips.
- **Pinned tabs sit under the Space name** (were above it). They stay per profile: Personal, Research and Entertainment share them; School has its own.

## Swipes: never skip, never ignored (2026-11-07)

- **One swipe = one Space, however long or fast:** when a swipe was already at its target, the landing finished instantly and its cleanup reset the gesture model, so the rest of that swipe's momentum looked like a new swipe (a second switch). The model now stays in "released" (swallowing its momentum) across the cleanup. A new swipe also requires the deltas to have dipped to ≤3px first (a new touch always starts slowly; one long drag, even with merged events, never does).
- **Immediate second swipe, no dead time:** no time cooldown any more (the 250ms lock made quick second swipes do nothing); a new touch = near-zero dip then three rising deltas, or a reversal. A swipe that starts while the previous one is still landing is kept and continues from the new Space instead of being dropped.
- **Slightly diagonal swipes register:** axis lock 1.2:1 (was 1.5:1) after 10px (was 14).
- Tests: long fast swipe moves exactly one Space; immediate second swipe switches twice; diagonal swipe switches; merged-event drag never re-engages.

## Floating sidebar is solid when it has no glass backdrop (2026-11-07)

- Owner: "when I open the sidebar no tabs are showing". With real data the floating card often had no blurred page snapshot behind it, so its 90%-alpha glass let the page show through; on busy pages (Google results) the Space name and tabs were unreadable. Now the card is solid unless a backdrop snapshot is actually there (`Overlay.tsx`).
- Verified on a copy of the owner's data (screenshots) and with the real cursor: revealing, resting over the tab column and leaving behave correctly.

## Floating sidebar robustness (2026-11-07)

- If the overlay page (re)loads while the floating sidebar is revealed (first launch, renderer crash recovery), the sidebar is opened again; before, the edge stayed "revealed" with nothing drawn (`overlayReload.spec.ts`).
- The swipe's hold on the old Space has a 1.5s watchdog, so a lost confirmation can never leave the sidebar showing the previous Space.

## Space swipe: the page switches when you lift your fingers (2026-11-07)

- The model used to switch only after the 380ms snap animation, so the new Space's page (and final list) appeared late. Now `space:activate` fires at release; the sidebar holds the old Space as "current" while the snap animates and adopts the new one in the same commit when it ends (the reused pane takes over, no jump). `SwipeLatest.realActiveSpaceId` / `setHeld`.
- Tests: the switch happens at lift (not a snap later); the pane-reuse and chaining tests still pass.
- e2e helper deletes its throwaway profiles on exit (2,000+ left over had used 17GB of disk).

## Import all sign-ins (not only Google) (2026-11-07)

- Settings → Profiles → "Import sign-ins": **All sites** copies every site's sign-in cookies from the chosen Vivaldi/Chrome profile (GitHub, Outlook, school sites…), **Google only** keeps the old behaviour. Same Keychain prompt and decryption; open web tabs of that profile reload. (`googleImport:run` `scope: 'all' | 'google'`.)
- Why: sites using "Sign in with Google" (GitHub for the owner) hit Google's embedded-browser block; importing the existing sessions skips sign-in entirely.

## Arc-style pinning; more friction on Space swipes (2026-11-07)

- **Pin = the logo grid at the top (Arc):** "Pin Tab (to the top)" in the tab menu, a pin button on each row's hover actions, and ⌘D (Arc's shortcut; settings v26 moves the old ⇧⌘D default) put the site into the top grid of logo-only squares, shared by the profile's Spaces. The grid's menu says "Unpin". (This grid was already there as "Favorites".)
- **Lock** stays the SigmaOS-style "stays in the list, can't be closed by accident", now under its own "Locked" label with a divider above the regular tabs.
- **Friction:** content moves 0.7× finger travel, lands on the neighbour from 55%, a flick needs ≥0.55 px/ms and ≥32px, the swipe engages after 14px, and the snap takes 380ms.

## One swipe never skips a Space (2026-11-07)

- Real macOS momentum wobbles (5, 4, 6, 3…), and the "two rising deltas = new touch" rule could turn one swipe's momentum into a second switch. Now: for 250ms after a release only a reversal (or a sudden big jump after the cooldown) can start a new swipe, and a new touch needs three clearly rising deltas (each ≥1.25×). Reversals still re-engage at once.
- Tests: wobbly-tail unit cases; e2e "one strong swipe with a wobbly tail moves exactly one Space".

## Space switches reuse the pane; heavier, longer swipe (2026-11-07)

- **No pop-in after a switch:** the previous / current / next Space are now one keyed list of `SpacePane`s, so the pane that was already showing as the swipe preview *becomes* the current list (same DOM: rows and favicons already there). Before, the current list was a separate element remounted on every Space change, so everything re-rendered and favicons re-loaded. Current stays first in the DOM.
- **More resistance, longer move:** content moves 0.9× finger travel (was 1.25×), lands on the neighbour from 45% (was 35%), flicks need 0.35 px/ms over 16px, and the snap uses a new `--dur-swipe` token (300ms, soft deceleration `--ease-swipe`; rail square follows the same timing).
- Test: the neighbour element becomes `.sb-cur` after a swipe (`spaceSwipe.spec.ts`).

## Lighter, easier Space swipes (2026-11-07)

- Content moves 1.25× finger travel (`SPACE_SWIPE.gain`), it lands on the neighbour from 35% of the column (was 50%), a gentler flick advances (0.25 px/ms over 10px; was 0.4 over 16) and the swipe engages after 8px (was 10).
- A drag that comes to rest before the fingers lift is judged by position only (no accidental flick from the movement before the pause).

## Swipe again right away (no cooldown between Space swipes) (2026-11-07)

- After a swipe, the rest of macOS's momentum tail was swallowed until it stopped (a new swipe needed a sudden jump ≥8px to 2.5× the previous delta), so a second swipe felt locked out for ~0.5–1s. Now a reversal of direction or two rising deltas in a row (momentum never rises) starts a new swipe immediately (`reengageRises`, `reengageRiseMin`).
- A new swipe that begins while the previous one is still snapping lands the previous one at once and switches, so swipes chain.
- Tests: chaining unit cases and an e2e that swipes twice without a pause (two switches, two Spaces over).

## Swipe between Spaces lands without the late "pop-in" (2026-11-07)

- Measured a real-input swipe frame by frame: the track reached the next Space at ~270ms but the switch was only requested at ~650ms. Causes: (1) finger-lift detection wanted strictly shrinking deltas, but macOS momentum repeats integer deltas (5, 4, 4, 3, 3…), so it often waited for the whole momentum tail (~1s); now a decayed run of non-increasing deltas counts (`momentumDecay`); (2) when the swipe was already at its target the snap still waited out its timer; now it finishes at once.
- The neighbouring Spaces' previews stay mounted (hidden, clipped) so their rows and favicons are ready before a swipe, and the preview highlights each Space's real active tab (`activeTabBySpace` in the snapshot).
- After: the new Space is final ~35ms after the snap ends.

## Spotify pill, real right-panel close slide, drag-resize the right panel, quicker left close (2026-11-07)

- **Spotify gets the Now Playing pill:** players that play through an `Audio()` element not in the page and never set the media session state (Spotify web) looked silent to the preload. Chromium's audible state (`audio-state-changed`) now fills in "playing" (`NowPlayingHub.setAudible`).
- **The right panel's close slide is real now:** captures showed that after the first native animated `setBounds`, later moves of the panel view stopped rendering (blank close, blank pill). The right panel never uses the native animation any more; open, close and size changes are stepped (~60 fps of plain moves). Verified with slow-motion mid-slide captures.
- **Drag to resize the right panel:** the grip runs the full height of the panel's inner edge (the page no longer covers it; `PANEL_GRIP_PX` / `--panel-grip`), the drag is tracked on the window, and it resizes whatever size is showing (Mini width or the Wide share).
- **Left sidebar closes sooner:** hide delay 320 → 200 ms (settings v25, old default only).
- Tests: stepped close + grip drag (`panelClose.spec.ts`), Spotify-style detached player pill (`nowPlayingPill.spec.ts`), audible fill-in unit tests.

## Sidebar detects "heading for the edge" sooner (2026-11-07)

- The reveal used to wait until the pointer was inside a ~10px strip at the edge. A quick move left often crosses that strip between two mouse events, and when the window doesn't touch the screen edge the pointer flies straight out of the window, so nothing opened until you came back and hovered.
- Now (settings v24, `edges.approachZonePx`, default 32px, Settings → Sidebars → "Approach zone"): moving toward an edge opens its sidebar as soon as the pointer is within 32px, and flying out of the window through that edge counts too. Sliding along the edge or moving away still doesn't open it.
- Tests: 5 unit cases + a real-input e2e (move left, skip the strip, leave the window → opens).

## Now Playing pill is back; smoother right-panel close (2026-11-07)

- **Bug:** with music in the right panel, sliding the panel away left an empty space where the Now Playing pill should be. The pill reused the panel's frame view, and after the native slide-out animation that view stayed unpainted on macOS (verified with screen captures; no-slide worked). The pill now has its own small view that is never animated, above the page at the bottom corner.
- The pill has **previous**, play/pause and next. Previous uses the site's shortcut (YouTube Music ⇧P, Spotify ⌘←; Apple Music unverified) or restarts the current track.
- Right panel close: ease-in-out (an accelerate-only curve put most of the wide panel's travel in the last frames) over 260 ms (settings v23; `rightPanel.closeMs`).
- Test: `tests/e2e/nowPlayingPill.spec.ts` (real audio in a panel, slide-out, pill controls).

## Fix: New Space dialog's Create button was off screen (2026-11-07)

- The icon picker (113 glyphs) made the dialog ~1030px tall, pushing **Create** below the window. The icon grid now shows about four rows and scrolls; the dialog fits the window and its footer (Cancel / **Create Space** or Save) stays pinned and visible. Regression test `tests/e2e/spaceDialog.spec.ts` (short window).

## Quicker edge sensing, smoother right-panel close (2026-11-07)

- Settings v22: resting at an edge reveals after 40 ms (was 100; moving toward it is still instant) and the minimum trigger strip is 10 px (was 6; the whole gutter still counts).
- The right panel slides away over its own `rightPanel.closeMs` (180 ms, Settings → Sidebars → "Right panel close animation"). It used the left card's close duration, which at the owner's 60 ms made the wide native panel vanish.

## Sidebar feel (2026-11-07)

- Settings v21: the sidebar opens with a calmer 220 ms slide (was 140 ms; very fast stored values ≤ 140 ms, like the owner's 60 ms, move to 220 ms) and starts hiding a little sooner (hide delay 400 → 320 ms). The close slide keeps its own setting.

## Swipe readiness, forgiving sidebar, drag the window anywhere (2026-11-07)

- **Swipe between Spaces no longer "pops in" late:** when a swipe starts, the neighbouring Spaces' active tabs get a live (hidden) page (`space:prewarm`), so after the snap main only swaps a ready view (measured switch 12–30 ms).
- **The floating sidebar doesn't close so easily (settings v20):** hide delay 150 → 400 ms (old default only), new `edges.leaveMarginPx` (32 px past the card still counts as over it, in Settings → Sidebars), and leaving the window through the sidebar's own edge (overshooting the screen edge) keeps it open until the pointer comes back elsewhere.
- **Drag the window from any blank glass:** the gutters around the page card, the top strip, the rail and footer blank space; buttons, lists, the favorites grid and the page itself stay interactive.
- Checked: Microsoft sign-in (login.microsoftonline.com, Outlook) loads normally in Lumen.

## Arc-style two-finger Space swipe (2026-11-07)

- **Swipe between Spaces** on the sidebar, docked (chrome view) and floating (overlay): the tab column (Space header row + list) follows the fingers 1:1 through a compositor-only `transform` written straight to the DOM (no React state, layout or IPC per frame). The neighbouring Spaces' real header + list are mounted beside it for the length of the gesture only (`SwipeTrack.tsx`, `SpaceSlide`). The rail's active square is a separate `.sb-rail-ind` that moves between the rail items by progress (colour mixed between the two Spaces). Only after the snap animation does it call `space:activate` once; the neighbour stays on screen until the snapshot confirms (no flash, no replay of the slide-in nudge).
- **Gesture model** `src/shared/spaceSwipe.ts` (pure, constants in `SPACE_SWIPE`, unit-tested): axis lock, 1:1 progress, rubber band at the first/last Space, end detection without wheel phases (Chromium does not expose them): a run of smoothly shrinking same-direction deltas means the fingers lifted and macOS momentum began, otherwise a gap in events; momentum after release is swallowed (a sudden big delta is a new touch); release velocity over a short window; snap to whichever Space is mostly showing, or the flick direction for a fast short flick. The snap uses the `--dur` / `--ease` tokens (reduced motion: instant).
- Not in the swipe sequence: Inbox and Quick Search (not rail Spaces). No swipe while dragging, with a menu/dialog/rename open, with a button held (resize handle) or over inputs.
- **TabHeader split:** `TabHeader` is now the top bar only; the Space header row is `SpaceHeadRow` and lives inside the swipe track. `swipe.ts` (discrete detector) is gone. No settings change (no `SETTINGS_VERSION` bump).
- **Page back/forward:** a horizontal wheel over a page never reaches the sidebar and never switches Spaces. `BaseWindow` `swipe` (macOS "Swipe between pages", two/three fingers) now runs Back / Forward. Electron 45 exposes no live two-finger page overscroll gesture, see HANDOFF.
- Tests: unit `spaceSwipe.test.ts`; e2e `spaceSwipe.spec.ts` (mid-gesture transform and rail square, past-half, flick, springback, both rubber bands, vertical scroll, page wheel, Inbox, floating sidebar, frame timing). Gallery: mid-swipe entry, light + dark.

## No emoji + Arc-style Favorites + URL pill (2026-11-07)

- **No emoji anywhere.** The Space rail is back to **colour circles** by default (active Space: raised round button with a ring in its colour); `sidebar.spaceIconStyle` is `'circle' | 'icon'` (icon = monochrome Lucide glyph). Seed Spaces use `lucide:` icons. Stored emoji icons are cleared by DB migration 10 and, defensively, on load / on write (`normalizeSpaceIcon`). The Space editor lost its emoji input; the icon picker is searchable (name + keywords, ~110 Lucide glyphs, "Automatic"). Emoji removed from the Move-to-Space menus, native Move menu, Settings Spaces rows and the gallery. `tests/unit/noEmoji.test.ts` scans `src/renderer/src` and `src/shared` (allowlist of ⌘ ⌥ ⇧ ↩ → arrows etc.).
- **Favorites (Arc-style).** A grid of square favicon tiles at the top of the tab column (below the top bar and URL pill, above the Space header); no titles (tooltip), tiles per row follow the column width (3 at the default), active tile ringed. One set per **profile**, shared by every Space of it; private Spaces and Quick Search have none (a private Space has no profile and nothing persists there, so a refusal toast explains). A favorite's tab is an ordinary tab with `favoriteId`, kept out of the Tabs list and every ordering; a click moves it into the current Space and focuses it, else opens the home URL in a new favorite tab. Away from home: "Back to <domain>" (tile hover button + tile menu). Add: drag a tab into the grid, "Add to Favorites" (tab and locked rows), ⇧⌘D (`tab.favorite`, toggles). Remove: drag out, "Remove from Favorites". Reorder by dragging. Never auto-archived; Done/close on a favorite tab only puts it to sleep; audible tabs are never suspended (existing exemption, now tested).
- **URL pill** between the top bar and Favorites: domain with a lock (https) or warning (http); click opens ⌘L. `sidebar.showUrlPill` (default on) in Settings → Sidebars.
- **Settings v19:** `spaceIconStyle` `'icon'|'emoji'` → `'circle'`; new `sidebar.showUrlPill`. **DB migration 10:** `favorites` table, `tabs.favorite_id`, emoji icon cleanup. **IPC:** `favorites:add|remove|move|open|reset` (list = `favorites` in the snapshot). **Command:** `tab.favorite`.
- Tests: unit (store, model, archive/suspend exemptions, migration, dnd slots, no-emoji, settings v19) and `tests/e2e/favorites.spec.ts`; gallery entries; `docs/screenshots/sidebar-{light,dark}.png` regenerated.

## Sidebar rework: icon rail, top bar, Space settings, one list (2026-11-07)

- **Space rail:** Spaces are Lucide glyphs (`Space.icon` = `lucide:<name>`, ~30 choices; emoji values keep working; no icon = a glyph guessed from the name, else `circle-dot`). The active Space sits on a rounded square tinted with its colour (`--space-tint-strength`). "+" is right below, the Inbox below it. Quick Search and Settings left the rail. **Settings v18:** `sidebar.spaceIconStyle` is `'icon' | 'circle' | 'emoji'`, default `'icon'` (the old default `'circle'` migrates to `'icon'`). The Space editor has an icon picker grid.
- **Top bar:** sidebar toggle (panel-left, same as ⌘S) after the traffic lights; site info, extensions, Quick Search (⌥⌘K) and Search (opens the ⌘T palette) on the right. **Back / forward / reload left the top bar** (they stay on ⌘[ ⌘] ⌘R and the page context menu).
- **Space header:** the Space name large with its icon (click the name to rename); a gear appears on hover and opens **Settings for <Space>**: Reset (confirm), Preferences (Separate profile: creates/reuses a profile named after the Space, off = Personal, with a note about per-profile logins and a link to Import Google sign-in; Incognito: warns inline that tabs reload and the Space is not kept) and Pinned extensions (unpin, "Add…" from the profile's installed extensions, limit 3).
- **Incognito for an existing Space (additive contract):** `space:setPrivate { spaceId, private }`, `BrowserModel.setSpacePrivate`, `Core.setSpacePrivate`. The Space moves to an in-memory partition and stops persisting (its stored rows are deleted by the existing scrub); off returns it to its profile and persists it again. The profile partition is never touched or erased.
- **One list:** a calm "Tabs" label (small icon, Space colour), locked rows first (lock at the right edge, open lock on hover), then folders and loose tabs. The Pinned tile grid (`LockedGrid`) is gone. Locked tabs may have subpages (**model change**: a locked tab can be a parent, its subpages stay unlocked, locking/unlocking keeps its children, ⌘-click on a locked opener makes a subpage, restore/reopen put a subpage back under a locked parent; locked tabs still can't be subpages). Subpage rows show a grip on hover/active; the active row is a tinted pill with ⋮, lock and ✓; a drop zone appears when dragging with nothing locked.
- **Footer:** faint row with Archive, Downloads (progress ring while active), Help (Settings → Shortcuts) and Settings.
- Tests: unit (model invariants for locked parents, `setSpacePrivate`, settings v18, space icons, dnd with locked rows), e2e sidebar-ui rewritten for the new UI plus Space settings flows.

## Feedback round 1: settings apply, faster sidebars, Sigma-style sidebar renderer (2026-11-07)

- **Settings root cause:** values always saved; several never applied. Fixed live apply for the left sidebar and right panel mode/width (seeded from the window session, never re-read; now pushed live and mirrored back on ⌘S / ⌥⌘S / drag), the Window-menu shortcuts (the menu group was never built), `tabs.restoreOnLaunch` (dead code), `archive.*` (waited for the next sweep), window vibrancy/material. New audit specs drive every key through the Settings UI and check the effect live and after relaunch, in the dev and packaged app.
- **Faster sidebars (settings v14):** instant reveal when moving toward an edge, sliding along it is ignored, resting waits `revealDelayMs`; the whole gutter triggers; 140/120 ms slides; glass backdrop captured while primed and the state broadcast deferred until the slide ends (no capture, IPC or React render mid-slide).
- **Sigma-style sidebar renderer:** Space rail (colour circles or emoji, active ring, tooltips, drag reorder, tab drop, right-click Edit/Delete with Undo, +, Quick Search, Inbox, Settings) and tab column (header with nav, Space name, +, per-Space extension pins, profile avatar; Pinned grid with lock badges; Tabs with folders "Mail (3 tabs)" and subpages; rename, Done strike-and-fade, ⋮/lock/Done hover actions, + New Tab, full menus, drag into/out of folders and onto Spaces). Extensions popover per-Space pin; password manager picker in Settings.
- **Fix:** the page card frame now includes the 48px rail (it painted over the column's right edge).
- **Shortcuts (settings v17):** Snooze ⌥⌘H → ⌥⇧⌘H (⌥⌘H is macOS Hide Others); a unit test rejects bare-key defaults, duplicates and macOS system shortcuts.
- Rebuilt and VMP-signed the .dmg; packaged smoke 9/9.

## Google sign-in: import from Vivaldi / Chrome (2026-11-07)

- **Removed** the identity-faking code that did not help: Firefox mode, the injected Google identity script (`lumen:identity`), the Google sign-in header rewrite and the clean sign-in takeover. Settings v16 drops `advanced.googleSignInCompat` / `googleSignInMode`.
- **Kept** one consistent Chrome identity: CDP `Emulation.setUserAgentOverride`, client hints / Accept-CH header pass, DNT/GPC.
- **New: Settings -> Profiles -> Import Google sign-in.** Reads Google cookies (google.com, youtube.com only) from a Vivaldi or Chrome profile (macOS Keychain prompt) into a Lumen profile. Tabs that land on Google's "not secure" page get a card offering the import and then continue to the original destination.


## Web-platform gaps: languages (2026-11-07)

- `navigator.languages` and `Accept-Language` now follow the macOS preferred languages (read at launch) in every tab, panel, Peek and private Space, plus Lumen's own UI sessions. Chrome-style q-values come from Chromium via the CDP `acceptLanguage` override and the session accept-languages; `src/shared/acceptLanguage.ts` mirrors the format for tests.
- Findings: `Notification.permission` cannot report "default" (Electron's check handler is boolean); `navigator.share` and platform passkeys need browser-side Chromium code Electron lacks.

## Sigma-style sidebar, main/model side (2026-11-06)

- **Folders** in the Tabs section (existing `folders` table / `tabs.folder_id`, no schema change): loose top-level tabs only, sharing the Space's top-level order with loose tabs. `folder:*` IPC, `tab:move {folderId}`, `tab:duplicate`.
- **⌘-click** opens a link as a subpage (setting `sidebar.subpagesOnCmdClick`). **Locked** tabs refuse ⌘W / Done with "Locked: unlock to close".
- **Space delete is soft**: "Space deleted · Undo" toast (`Toast.kind 'spaceDeleted'`), `space:restore`, purge when the toast is dismissed; ⌘Z restores only for keys typed in Lumen's own UI and never while a text field has focus.
- **Quick Search** (`Space.kind 'quick'`, ⌥⌘K / `space:toggleQuick`): temporary Space, cleared (closed, not archived) when left.
- **Commands** `space.new`, `folder.new` (`sidebar:intent`), `space.quickSearch`, `extensions.passwordManager`. Fix: `space.next/prev/moveUp/moveDown` were swallowed by the ⌘1–9 handler.
- **Space rail geometry** (`SPACE_RAIL_PX` = `--rail-width` = 48): docked sidebar = rail + tab column; `sidebar.keepRailVisible` keeps the rail on screen in auto-hide mode.
- **Extensions per Space**: DB migration 9; `pinnedSpaceIds` fully works, `setSpaces` for specific Spaces is stored but reported unsupported (one session per profile).

## Phase 8 follow-up — VMP-signed build, app icon choice (2026-11-06)

- **The .dmg is now production VMP-signed** through the owner's castLabs EVS account ("Signature is valid: streaming, 1349 days left"). The signature is applied before ad-hoc code signing and verified again inside the final .dmg.
- **App icon:** "Serif L" (C) is the bundle icon.
  - New setting **Settings → Appearance → App icon**, with previews of Serif L, Glow and Page card.
  - It switches the Dock icon live (`app.dock.setIcon`), is remembered, and is applied on launch (settings v12).
- Tests: unit and e2e for the icon setting; the packaged smoke test has 10 checks.

## Phase 8 — macOS packaging (2026-11-06)

- **`npm run dist:mac` builds `Lumen-0.1.0-arm64.dmg`** (about 130 MB, drag to Applications) for this Mac (Apple M4). It uses the castLabs Electron, so Widevine ships. Only the .dmg is kept afterwards.
- **Signing:**
  - The app is ad-hoc signed.
  - The castLabs VMP signing hook runs first, as castLabs requires on macOS.
  - Developer ID and notarization are configured but switched off; enabling them is one line (`mac.identity`) plus `notarize: true`.
  - **EVS isn't set up yet**, so this build has the development Widevine signature (see docs/DRM-SETUP.md).
- **Default browser:**
  - The app registers http/https and .html/.webloc.
  - Links and files from other apps open in the Inbox.
  - "Set as default browser" is in Settings → General, and the onboarding step is enabled in packaged builds.
- **Data:** the same data folder as dev, so nothing moves. It was verified on a copy of the real data: the Profiles migration ran as approved, and history and settings came through.
- **Packaged smoke test** (`npm run test:packaged`): every preload, SQLite, Widevine, outside links and files, the default-browser offer.
- **Icon:** provisional "Glow" option (warm ivory tile, terracotta sun) until the owner picks.
- **Not included:** auto-update (needs a signed app) and a universal build (estimated about 245 MB .dmg).

## Phase 7 — Profiles and Chrome extensions (7a + 7b) (2026-11-06)
Built with four agents in parallel worktrees (each deleted after merging), on contracts committed to main first. 7c (1Password desktop-app link) was skipped by the owner.

- **Profiles (Arc-style).** Logins, cookies and extensions belong to a profile; every Space shares "Personal" by default, and any Space can use another profile (Space editor picker, Settings → Profiles).
  - Lossless migration: Inbox's partition becomes Personal; a Space with data keeps it as its own profile (same-name Spaces share it); empty Spaces and the web panels join Personal. The DB is backed up first; no partition data is moved or deleted.
  - Moving a tab to a Space on another profile reopens it in that profile's session.
- **Extensions core.**
  - Install from a Chrome Web Store link or ID, with a plain-language permission card before anything installs.
  - Per-profile: enable, pin (max 3), remove, daily updates.
  - **VPN / `chrome.proxy` extensions are refused** with "VPN extensions can't protect traffic in Lumen yet. Use the VPN's desktop app instead; it covers Lumen automatically." There is never a fake "connected" state. Manifest V2 is refused too.
- **Security wall (each with a test):**
  - Extensions only ever load into profile sessions, never Lumen's UI sessions, and only web tabs are visible to them.
  - The library's cross-session channel is removed, and Lumen UI IPC rejects web and extension senders.
  - There is no `chrome.debugger`.
  - Web pages in an extension-enabled profile still see exactly the globals of a bare page.
- **Compatibility (7b):**
  - Lumen forwards `webRequest` events to extensions. Extensions act first, the ad blocker coexists, and Lumen's identity headers are applied last, so no extension can break Google sign-in.
  - `chrome.identity.launchWebAuthFlow` works.
  - **1Password's startup crash is fixed** (the real Web Store build now starts and its popup renders). The cause was the `browser.*` alias missing.
  - Runtime `chrome.permissions` requests show a card and are never silent.
  - `sidePanel` opens in the right panel.
  - `fontSettings.getFontList` works.
  - Native messaging reports missing hosts.
  - **Gap: `declarativeNetRequest` isn't implemented** (MV3 blockers can't block yet).
- **UI:**
  - One quiet extensions icon by the shield, with a popover that has pin toggles.
  - Up to three pinned icons on a slim row under the header (nothing when none are pinned).
  - Popups as floating cards, the permission card, and Settings → Extensions.
- **Also:** music supports several services (settings v11). The smoke spec pins its test cursor, because a real mouse near the edge primed the overlay and made it flaky.
- Tests: unit 735; new e2e `profiles`, `extensions`, `extensions-ui`, `extensions-compat` (plus `security` additions); targeted runs green.

## Fixes — Chrome identity everywhere, Vivaldi Trash, test hygiene (2026-11-06)

- **Every site now sees Google Chrome 156 on this OS, consistently.**
  - **JS side:** a creation-time CDP `Emulation.setUserAgentOverride` with full metadata (`webContents.debugger`) gives a native `navigator.userAgentData`, including high-entropy values, plus `navigator.platform` and the reduced UA. It's applied before any navigation and never changed.
  - **Request side:** Electron sends no `Sec-CH-UA*` on navigations and never honours Accept-CH, so one header pass adds the canonical low-entropy hints to every request, and the requested high-entropy hints after an Accept-CH opt-in (same-origin, persisted per Space, never for private Spaces).
  - **Verified equal** on a local site, google.com and accounts.google.com. Google requests all six high-entropy hints, and they match the JS values. `navigator.webdriver` stays false.
  - **accounts.google.com Chrome mode** no longer injects a JS imitation of `userAgentData`; the native one is used. Firefox mode is unchanged.
- **Vivaldi Trash:** an opt-in checkbox on the import step brings Trash bookmarks into an "Imported from Vivaldi" folder.
- **Not done: Vivaldi open tabs and Workspaces.** Open tabs exist only in Vivaldi's binary session log, so a parser would be too fragile.
- **Tests:** the live Google search runs only with `LUMEN_E2E_GOOGLE_PROFILE`, and e2e runs never fetch live search suggestions. New `clientHints.spec.ts`; `google.spec.ts` gains header/JS consistency checks (page loads only).

## Fixes — Google links, Vivaldi import (2026-11-06)

- **Google: "nothing opens."** With Google sign-in compatibility on (the default), every navigation that redirected through accounts.google.com was aborted (`ERR_ABORTED`) and snapped back to the previous page. That covers signed-out Gmail, Classroom and Docs, plus the search results and links that open them.
  - **Root cause:** `attachGoogleSignInCompat` called `webContents.setUserAgent()` on `did-start-navigation` and `will-redirect`. Changing a WebContents' UA override mid-navigation cancels it.
  - **Fix:** removed the per-tab switch. The session-level header rewrite already covers every request to accounts.google.com, and the identity script covers the page's JS.
  - **Bisected:** compat off made it work and compat on (either mode) broke it. Ad blocker, DNT/GPC, Peek and window routing were each ruled out.
  - **Regression test:** `tests/e2e/google.spec.ts` drives the built app over raw CDP (`tests/e2e/helpers/cdp.ts`), because Playwright's Electron launcher sets `navigator.webdriver` and Google then serves its bot page.
    - Covers: google.com loads; Gmail, Classroom and Docs links redirect through accounts and land (both modes); search plus normal, ⌘ and middle click on results; the accounts.google.com sign-in page with the Chrome identity; no identity on google.com.
    - Fails on the old code.
    - The search test skips when Google serves `/sorry` to a fresh profile. `LUMEN_E2E_GOOGLE_PROFILE=<userData dir>` runs it on a copy of a real profile.
- **Onboarding import: Vivaldi first,** then Chrome, Brave and Edge (same Chromium profile format).
  - A browser picker shows when more than one is installed.
  - Vivaldi's `trash` root and Partner (sponsored) speed dials are never imported.
  - Under `LUMEN_TEST`, a browser is only detected through `LUMEN_<ID>_DIR`, so tests never read a real profile.
  - The IPC channel `onboarding:importChrome` is now `onboarding:import { browser, … }`.

## Phase 6 — Polish & safety (2026-11-06)
Five agents worked in parallel worktrees (each worktree was deleted right after its merge). Integration, the settings bump and the animation sweep were done on main.

- **Theme editor AA confirm (Phase 5 follow-up).**
  - A window or card colour, or a theme file, that drops text below 4.5:1 asks "Some text may be hard to read. Save anyway?" first. Cancel restores the field.
  - The check reads the built-in tokens through a `.tokens-base` opt-out, so your current colours don't skew it.
- **Ad-block site info.**
  - Blocked requests are counted per tab, and the count resets on each new page.
  - A popover shows the host, whether the connection is secure, "Blocked on this page: N", a per-site "Block ads and trackers on <host>" switch (stored in `privacy.adblockExceptions`, so it shows in Settings) and "Manage exceptions", which opens `lumen://settings#privacy`.
  - It opens from a shield in the ⌘L bar and one in the sidebar top bar.
- **Permissions.**
  - Styled prompts in the overlay for camera, microphone, location, notifications, clipboard-read and screen share. Screen share has a source picker.
  - Prompts queue per tab. Esc or a click-away blocks for this time only. Navigating away denies.
  - "Remember for this site" is off by default. Choices are stored in SQLite (migration 4), and never for private Spaces.
  - Nothing is ever granted without an explicit or remembered Allow.
  - Settings → Privacy lists choices by site, with change, remove and "Remove all".
- **Downloads.**
  - A download manager, with the list in SQLite (migration 6); private-Space downloads stay in memory.
  - A quiet ring in the sidebar while anything is downloading.
  - `lumen://downloads` (⇧⌘J; ⌥⌘L was taken by Lock tab) offers Open, Show in Finder, Cancel, Retry (resumes in place when possible), Remove and Clear.
  - Opening an executable or disk image asks first, and main enforces that too, not only the page.
- **Error pages.**
  - Calm cards for offline (retries quietly when the network returns), DNS, timeout, refused and reset.
  - Certificate errors are always rejected by default. The card's primary button is "Go back"; "Proceed anyway" sits behind Advanced and allows only that host + fingerprint + partition, in memory, for this session.
- **Crashes.**
  - A crashed tab keeps its reload screen.
  - The chrome, overlay, panel frame and internal pages reload themselves, at most 3 times in 30 seconds.
  - A GPU or child process crash is logged and every view repaints. The handlers never throw.
- **Private Spaces never touch disk.** Fixed leaks:
  - history and visit titles
  - tab and Space rows
  - archive (now in memory)
  - the ⌘⇧T stack
  - session restore (active Space, active tab per Space and splits now drop private Spaces)

  Deleting a private Space now wipes its partition, and a startup purge removes rows left by older builds. An e2e test scans every file under userData for the private cookie, storage value, title and URL.
- **Onboarding** (`lumen://welcome`, first run only, every step skippable):
  - name
  - Chrome import of bookmarks and history (from a copy of History, never passwords or cookies; bookmarks go in SQLite, migration 5, and appear in ⌘T)
  - Spaces
  - music service
  - default browser (packaged builds only)
- **Animation sweep.**
  - A shared `lumen-enter` (fade + `var(--nudge)`) now covers UI that used to pop in: crash and error cards, certificate Advanced, inline confirms, status notes, the download confirm, onboarding status and prompt sub-parts.
  - Palette rows deliberately don't animate.
- **Fix found during integration:** a permission prompt raised before the overlay page had loaded, or while it reloaded after a crash, was silently blocked. It is now re-shown, and there's a regression test.
- **Settings v9** adds `network.autoRetryOffline` and `network.offlinePollSeconds`. DB migrations now run 4 → 5 → 6.
- Tests: unit 643. New e2e specs: `errors`, `downloads`, `permissions`, `siteinfo`, `private`, `onboarding` (each also passes alone).

## Phase 5 — Customization: theme editor, theme files, Do Not Track (2026-11-06)

- **Fix: the Settings tab now updates live.** Main only ever pushed `state:update` to the chrome, overlay and panel frame, never to the `lumen://settings` tab. Changes made outside the page's own controls (menus, ⌘S, theme import, a reset) didn't show until you reopened Settings. Internal tabs now get the same read-only state push; web tabs never do. A regression test is in `settings.spec.ts`.
- **Theme editor** (Settings → Appearance, at the top):
  - A live preview: a miniature window in light and in dark, drawn with the real tokens, plus a WCAG AA readout (text on window, text on card, secondary on card) that turns red below 4.5:1.
  - New colours per mode: window and card colour (light/dark), each Default or a hex value. `--bg-rgb` and `--surface-raised` are derived from them.
  - A new **Serif font** setting (`--font-serif`), next to the interface font.
  - Accent, radius, glass, density and fonts were already settings; the preview reflects all of them.
  - Mechanism: `useTheme` writes a `#user-theme` stylesheet that mirrors the token selectors (`:root`/`.theme-light`, `[data-theme='dark']`/`.theme-dark`, system dark). The accent moved from an inline `:root` style into this stylesheet, so the preview cards pick it up too. Custom CSS still loads after it and wins.
- **Theme files:** Export theme (named JSON), apply a theme from a file or paste, and Reset theme (two-step confirm).
  - `src/shared/theme.ts` has its own zod `ThemeSchema` (`format: "lumen-theme"`, `version: 1`), built from the settings schema fields, so bounds can't drift.
  - Applying a theme only touches theme-owned settings, never shortcuts, custom CSS, light/dark choice or behaviour.
  - Invalid files are rejected with the offending field named, and nothing changes. New IPC: `theme:export`, `theme:import`, `theme:reset`.
- **Do Not Track** (Privacy): `privacy.doNotTrack` sends `DNT: 1` and `Sec-GPC: 1`. The one `onBeforeSendHeaders` listener per session is re-installed when the setting changes. It watches every URL only while the setting is on; otherwise it stays scoped to accounts.google.com, as before.
- **Settings v8** adds `appearance.colors`, `appearance.font.serif` and `privacy.doNotTrack`; the migration only bumps the version.
- **PLAN §4 options not added, and why:**
  - `privacy.blockTrackers`: the blocker loads one combined ads+tracking engine. Splitting it means two engines/caches, which isn't worth it while `adblock` covers both.
  - `privacy.clearPrivateOnClose`: private Spaces already use in-memory partitions, so they're always cleared.
  - `peek.modifier`: superseded by `peek.modifierClick` (Phase 4).
- **Disk:** removed the 15 merged agent worktrees in `.claude/worktrees/` (~5.8 GB freed). The 15 `worktree-agent-*` branches are still there.
- Tests: unit 540 (new `theme.test.ts`, `privacy/signals.test.ts`); e2e new `theme.spec.ts` (4), `settings.spec.ts` +1. Gallery: theme preview + optional-colour control.

## Fixes — snappier edges, expandable right panel, Google sign-in identity (2026-11-06)

- **Edges react to events, not polling.** `before-mouse-event` on every view (page, chrome, overlay, panels, Peek) feeds the edge controller in the main process. Reveal and hide each run on one exact timer, and a slow poll only covers the cursor leaving the window.
  - **Flick:** throwing the pointer at an edge (≥ 1.5 px/ms, configurable) reveals with no delay.
  - **Warm views:** near a hidden edge, the overlay and panel views are made visible off-screen, so the compositor is already painting. The floating sidebar stays mounted, and opening it is a class flip.
  - **Defaults (settings v7):** reveal 40ms, hide 150ms, open slide 180ms, close slide 150ms. Old default values migrate; custom ones are kept. Flick sensitivity and both slide durations are in Settings → Sidebars.
  - **Measured** (`scripts/measure-edge.mjs`), median:
    - left edge → first moving frame: 232ms → 73ms (40ms of that is the reveal delay); flick: 23–34ms
    - leave → close starts: 340ms → 172ms
    - right edge → slide starts: 161ms → 41ms
    - no dropped frames
- **Right panel sizes: Mini / Wide / Full.**
  - An Expand button in the panel strip cycles the sizes, and Esc steps down.
  - Size is remembered per panel; Music opens Wide.
  - Wide (50% of the window) floats over the page. Full covers the page area.
  - Expanded panels stay open until you collapse them or click the page.
  - Drag-resize cap: 60% of the window (was 520px). "Open as tab" is in the panel menu.
- **Panel frame follows the theme.** It never received UI state, so it was always light; it now gets read-only state. Its strip has a solid base, so page text no longer shows through when it floats.
- **Google sign-in:** `advanced.googleSignInMode`, Chrome (default) or Firefox, behind the existing compatibility toggle.
  - **Chrome:** a matching UA, Sec-CH-UA with "Google Chrome", full version list, and `navigator.userAgentData` that all agree on accounts.google.com.
  - **Firefox:** the Firefox UA, with `userAgentData` and `window.chrome` hidden.
  - **Mechanism:** an identity-only main-world script via `contextBridge.executeInMainWorld`. Main is the authority over the new `lumen:identity` channel, which only answers for exactly `https://accounts.google.com`.
- Tests: unit 516; e2e `edge.spec.ts` (5), `panelSize.spec.ts` (6), `googleIdentity.spec.ts`, updated `useragent.spec.ts`.

## Phase 4 — Peek, Snooze, restore under parent, external links → Inbox (2026-11-06)
Two agents in parallel (Peek; Snooze + restore), then integration.

- **Peek:** a floating preview card over the page with a control bar (Open as tab ⌘↩, Open in split, Close).
  - Opens when a **locked** tab follows a link to another site, and on ⌘⇧-click (both toggles in Settings).
  - Esc or a click on the scrim closes it with the standard close motion. Switching tabs or Spaces dismisses it.
  - "Open as tab" hands the **same WebContents** to a new tab placed right after the opener: no reload, scroll and form state kept.
  - The Peek page is sandboxed with only the media preload, like any tab (it has no `browserAPI`, and the e2e checks this).
- **⌘↩ is context-scoped.** It is intercepted only inside a Peek page and is not registered as a system menu key, so web apps keep their own ⌘↩ (send in Gmail/Slack).
- **Snooze:** in the row menu, choose Snooze ▸ Later today / This evening / Tomorrow / This weekend / Next week, or pick a date and time. ⌥⌘H opens the same presets for the active tab.
  - A snoozed tab leaves the sidebar, the palette and auto-archive, and its view is freed.
  - When it's due, it comes back at the top of its Space with one toast ("“Title” is back · Open").
  - The Archive popover lists snoozed tabs with "Open now". Locked tabs refuse to snooze.
- **Restore under the old parent:** a subpage that was marked Done goes back under its parent when restored, if that parent still exists. Otherwise it goes to the top of the list.
- **Links from other apps land in the Inbox** (`open-url`, a second instance, or argv). Non-web URLs are ignored.
- DB migration v3 (`tabs.snoozed_until`, `archived_tabs.parent_id`). Gallery: Peek and Snooze sections.
- Tests: unit 468 (+ snooze model/scheduler/DB, palette excludes snoozed, shortcut context scoping); e2e `peek.spec.ts` (6), `snooze.spec.ts` (4), `inbox.spec.ts` (2).

## Phase 3 — ⌘T command palette (2026-11-06)
Two agents in parallel (search engine; palette UI), then integration.

- **⌘T opens the palette** over the page in the same glass card style as the ⌘L bar. Esc closes it and returns focus to the page.
- **Top row:** "Go to <url>" for URL-like input, otherwise "Search <engine> for …" (engine from Settings, default Google).
- **Sections in order: Tabs, History, Archived, Actions, Suggestions.** Empty sections are hidden, with N per section (Settings → General).
  - **Tabs:** every Space, current Space ranked first; Enter switches to the tab instead of duplicating it.
  - **History:** frecency × fuzzy match, host matches weigh more, open tabs are not repeated. Deep history (full-text search) merges in for queries of 3+ characters.
  - **Archived:** restore with Enter (Settings toggle).
  - **Actions:** every command with its shortcut, plus Switch to Space, New Space, theme and Open settings.
  - **Web suggestions:** fetched in main without cookies, debounced 120ms, previous request cancelled per keystroke, stale replies dropped. Local results never wait. Google/DuckDuckGo/Bing/Brave; none for Kagi/custom.
- **Ranking:** a pure, precomputed fuzzy matcher (`src/shared/paletteRank.ts`) runs in the overlay on every keystroke against an index main pushes when tabs, history or settings change.
- **Measured** (e2e, real app, 10,000 real history rows):
  - ⌘T → visible: median 28–34ms
  - keystroke → DOM updated: max 8.5–8.8ms, median ~5ms (1–2 character queries rank the top 2,000 history rows by frecency; longer queries search all)
  - unit bench: ~5ms per keystroke, prepare 9–13ms
- Execute path is strictly validated (zod discriminated union).
- New settings: `palette.maxPerSection` and `palette.includeArchived` (schema v5; Settings coverage test enforced their controls).

## Phase 2.9 — Smooth sidebar motion + Settings page (2026-11-06)
**Motion**
- Sidebars now visibly slide away. The exit animation plays fully, the overlay reports `transitionend`, and only then is the view hidden (with a safety timeout).
- Interruptible: coming back mid-close reverses from the current position. CSS transitions retarget, and native animations are never cancelled by identical re-layouts (memoized `setBounds`).
- Tokens: open 240ms decelerate (`--dur-open/--ease-open`), close 200ms accelerate (`--dur-close/--ease-close`).
- Only transform and opacity animate, with `will-change` only while moving.
- Reduced motion: fade only (`--slide: 0`).
- `appearance.motionScale` sets animation speed. Developer slow motion ×10 is in Settings, plus a dev-only View menu item.
- Pinned mode: the page card glides with Electron's native `View.setBounds({ animate })` (compositor-driven), and the card frame and docked sidebar animate in sync.
- Right panel: native slide in/out from past the edge.
- Measured on YouTube (`scripts/measure-motion.mjs`, rAF intervals in page, overlay and chrome):

| Animation | Max frame | Frames > 20ms |
|---|---|---|
| Peek open+close | 17.8ms | 0 |
| Pin/unpin page glide | 17.7ms | 0 |
| Right panel | 17.7ms | 0 |
| Per-frame `setBounds` (rejected) | 33.3ms | 1 |

- The floating sidebar and right panel are now rounded inset cards that curve with the window corners.

**Settings page** (`lumen://settings`, ⌘, or the sidebar gear)
- Search across everything, a category list, live changes, reset per setting and "Reset all".
- Every schema key has a control. `tests/unit/settings/coverage.test.ts` fails if one is ever missing (or stale).
- Shortcut recorder with conflict detection, Spaces and panels management, custom CSS with live preview, import/export JSON, clear browsing data, and ad-blocker exceptions.
- Hosted in a privileged, navigation-locked internal view (own partition). Typing `lumen://settings` in a web tab opens the real Settings tab instead.

**Privacy back ends**
- **Ad and tracker blocker:** `@ghostery/adblocker-electron`, network-level only (no injected frame scripts, so pages still see no extra globals). Cached lists, refreshed daily. Per-site exceptions match on the real top-level page.
- **Downloads:** folder setting, ask-where-to-save, unique filenames.
- **Clear data:** history and archive honor the time range. Cookies and cache can only be cleared fully (Electron limitation, surfaced to the UI).

**Tests**: 364 unit, 29 e2e (incl. settings security).

## Phase 2.75 — SigmaOS interaction model, auto-hiding sidebars, right panel (2026-11-06)
The look is unchanged (Phase 2.5 design system). The setup and interaction model now follow SigmaOS.
Research: `docs/research/sigmaos/` (4 agents → SIGMAOS-SPEC.md, GAP-ANALYSIS.md). DRM: `docs/research/DRM.md`, `docs/DRM-SETUP.md`.
Built by five parallel agents in worktrees (edge reveal · tabs-as-tasks model/storage · sidebar UI · right panel + Now Playing · split + suspension), then integrated.

**Platform**
- **castLabs Electron 45.2.1+wvcus** (Widevine) as its own commit. Widevine is available on Spotify/Apple Music/SoundCloud/YouTube Music pages; the component installs on first launch (~1.6s, never blocks offline). EVS signing script + steps are in `docs/DRM-SETUP.md`.

**Auto-hiding sidebars (one shared edge-reveal system)**
- Left tab sidebar and right panel each have two modes: **auto-hide** (default; reveal after 120ms at the edge, hide 300ms after leaving, floats over the page with no reflow) and **pinned** (page card shrinks).
- Never hides mid-drag, while typing, renaming, or with a menu/popover open.
- 4px glass edge hints (setting).
- ⌘S / ⌥⌘S cycle hidden → peek → pinned; hold to peek.
- Mode and width persist.

**Tabs as tasks**
- **Done** is the one dismissal: ⌘W and ✓ archive. "Close without archiving" discards. ⌘⇧T brings back the latest Done or closed tab (survives restarts).
- **Locked** = the old pinned: tile grid, home URL. Locked tabs refuse Done/⌘W with "Locked · Unlock" and never auto-archive or suspend.
- **Subpages replace folders**: one level, collapsible, indent/outdent (⌥⌘→/←), ⇧+click opens a link in split. Existing folders are migrated (first tab becomes the parent, named after the folder).
- Rename (double-click/F2), Move to Space (menu, drag onto a chip, ⇧⌘M).

**Spaces**
- Space row at the top (emoji chips + name).
- Built-in **Inbox** for links from other apps.
- **Private Spaces** (in-memory partition).
- Next/previous Space ⌥⌘↓/↑, reorder ⌥⇧⌘↑/↓.
- **Archive** popover with search + Restore.

**Right panel**
- Web panels with a switcher strip, "+" to add any site, rename/reorder/remove.
- Shared `persist:panels` partition across Spaces, background throttling off, never discarded.
- **Music** panel by default (preset **Spotify**; YouTube Music / Apple Music / SoundCloud / custom).
- **Now Playing pill**: an isolated-world media preload reads only Media Session metadata/state on one channel. Play/pause act on media elements; "next" uses site shortcuts (YT Music Shift+N, Spotify ⌘→) or seek-to-end.

**Split view, focus, suspension**
- Split: 2–4 cards with 8px gaps, resizable gutters, swap/close from the sidebar row menu, drag a tab to the page edge, persisted per Space.
- Focus mode (⇧⌘F) hides both sidebars.
- Idle tabs suspend after 30 min and restore their scroll position. Locked, audible and panel views are exempt.

**Google sign-in compatibility**
- Clean Chrome UA everywhere (every partition).
- On `accounts.google.com` only: Firefox 159 UA in the header and `navigator.userAgent`, no Sec-CH-UA. Chrome is restored on leaving.
- Setting `advanced.googleSignInCompat` (default on). Settings schema v3.

**Fixed during integration**
- Sandboxed preloads were bundled with a shared chunk they can't `require` (both would have failed to load). Split shared constants into dependency-free modules, with a regression test.
- Focus-race flakes in e2e: re-take focus per test, plus a `testCursor` seam for edge tests.

**Tests**: 315 unit + 25 e2e, including:
- security: page globals identical to a preload-less view; preloads self-contained
- edge brush-vs-dwell and holds
- tabs-as-tasks lifecycle
- panels
- user-agent tests on the real network

Plus `scripts/verify-music.mjs` (network check: music survives hide/Space switches/tab churn; pill controls work).

## Phase 2.5 — Design pass (2026-11-05)
A design system first (`src/renderer/src/styles/tokens.css`), then everything restyled on top of it. The only behaviour additions are the ones the brief asked for: the hover Done ✓ action, the greeting page, and moving toasts to the bottom centre.

**System**
- Tokens for every colour, radius, space, shadow, font and motion value. Light/dark per the brief, and `.theme-light` / `.theme-dark` scopes so both render side by side.
- Inter + Newsreader bundled locally (`@fontsource-variable`). Serif only for the greeting and calm moments. 11px/600 caps only for tiny section headers.
- Lucide icons at 16px with a 1.5px stroke everywhere.
- Motion: 180ms `cubic-bezier(0.2, 0, 0, 1)`, fades plus 6px nudges only, zeroed under reduced motion.
- `/design-gallery` dev page (`LUMEN_GALLERY=1 npm run dev`, or `node scripts/gallery-shot.mjs out.png`) renders every component in light and dark, with live WCAG contrast readouts. `scripts/screenshots.mjs` captures the real app.

**Structure**
- The page floats as a card: 8px inset on outer edges, 10px radius, 1px hairline, soft shadow. Main computes the native view rect to sit exactly inside the card (`contentRect`, `setBorderRadius`). New settings: `appearance.pageInset` (0 = edge to edge) and `appearance.radius`.
- The window background is warm ivory glass over vibrancy with a faint Space tint. The sidebar has no border and flows into it.

**Components**
- **Tab rows**: borderless, hover tint, active = raised pill + 13/500 + 2px Space-colour marker. Done ✓ and × appear on hover. Unloaded tabs show a readable name from the URL path ("Kerr metric") instead of a raw URL.
- **Pinned tiles**: 44px soft tiles with a hairline. Active gets a 1px accent ring + soft halo.
- **Space switcher**: small dots + the current Space name (12px secondary).
- **Header nav**: quiet icon buttons, tertiary until hover. Traffic lights centred on the header row.
- **Toasts**: bottom-centre surface cards (radius 14) in a small passive overlay that never takes focus, steps aside for the URL bar/palette and comes back.
- **Empty Space**: serif "Good evening, {name}" + date. `profile.name` setting added (onboarding/settings UI come later).
- **Space palette**: muted, earthy (sage, clay, slate blue, sand, dusty rose, plum, moss, ink). Seeds use slate blue / sage / clay.

**Deviations from the brief (to meet WCAG AA, which the brief also requires)**
- `--text-tertiary`: #9A968D → #726E65 (light, 2.7→4.6:1). #75726B → #8F8C85 (dark, 3.2→5.1:1). The brief values are kept as `--text-disabled`.
- Accent as small text or a filled button uses `--accent-text` #BD5836 (4.55:1). Rings, dots, markers and the progress line keep #C96442.

**Bugs fixed**
- The toast read "Restore · Restore".
- Overlay messages sent before the overlay page loaded were dropped, which lost the launch-time archive toast.

**Tests**: 155 unit, 14 e2e. Two e2e assertions hardcoded "collapsed page starts at x = 0"; they now assert the card geometry.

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
