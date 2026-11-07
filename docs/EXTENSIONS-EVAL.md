# Phase 7: Chrome extensions, evaluation (2026-11-06)

Evaluation only. Nothing here is built into Lumen. Every result below comes from a throwaway harness:
[`docs/extensions-eval/harness.cjs`](extensions-eval/harness.cjs).
- It ran under Lumen's own castLabs Electron (45.2.1, Chromium 156), with a separate profile that has since been deleted.
- Extensions were installed for real from the Chrome Web Store.
- The test page was a local login form plus a textarea.
- A `webRequest` listener was on the session, as on every Lumen Space session.

## Libraries

| Package | Version | Date | License | Role |
|---|---|---|---|---|
| `electron-chrome-extensions` | 4.10.0 | 2026-10-25 | MIT | `chrome.*` APIs on top of Electron's partial extension support, action popups, toolbar element |
| `electron-chrome-web-store` | 0.13.0 | 2025-07-02 | MIT | Install, update and verify CRX files from the Chrome Web Store |

- **Manifest V3:** supported. Every extension tested is MV3 with a service-worker background, and service workers ran for 6 of 9.
- **Web Store:** reachable from this network (the page and CRX downloads both work).
- **Prerequisites:** the library needs Electron ≥ 35 and sandboxed renderers, both of which Lumen already has.

## Results

| Extension (version) | Installs? | Popup works? | Content scripts work? | What breaks | Fixable? (effort) |
|---|---|---|---|---|---|
| **Bitwarden** (2026.10.2) | ✅ | ✅ (signed-out screen) | ✅ | Autofill and unlock untested: they need a vault account, and I didn't create one. `webRequest.onAuthRequired` (HTTP-auth autofill) never fires because of Lumen's own `webRequest` listeners. Biometric unlock needs its **optional** `nativeMessaging` permission granted (a `chrome.permissions.request` prompt) plus the Bitwarden desktop app (not installed). `sidePanel` is missing. | Yes. Permission prompt **S**, `webRequest` bridge **M**, side panel **M** |
| **1Password** (8.12.44) | ✅ | ❌ blank | ✅ | Its service worker crashes on startup with `chrome.windows` undefined (`WINDOW_ID_NONE`) at first evaluation, so registration fails, the popup is empty and nothing works. The native-messaging plumbing itself works (verified below). Desktop integration also needs the 1Password app (not installed), and 1Password checks the browser's code signature. | Service worker: **S–M** (inject `chrome.windows` before the worker runs; library fix). Desktop app: **M**, plus Phase 8 signing and 1Password's approval of Lumen as a browser |
| **Dark Reader** (4.9.135) | ✅ | ✅ | ✅ (page darkened) | `fontSettings` is missing (the font list in its settings is empty). | Yes, **S** |
| **Grammarly** (14.1345) | ✅ | ✅ (signed-out) | ✅ (inline checker elements attached) | `chrome.identity` (sign-in uses `launchWebAuthFlow`) and `sidePanel` are missing. It opened its welcome tab on install, which worked. | Yes. Identity **M**, side panel **M** |
| **React DevTools** (8.0.0) | ✅ | ✅ | ✅ (global hook present) | Nothing seen. Its DevTools panel page (`main.html`) loads inside DevTools, but I didn't see the Components tab with a real React app. | Likely nothing |
| **Tone Generator** | ✅ | ❌ (loading skeleton forever) | n/a | `chrome.identity` is missing (`launchWebAuthFlow`) and its worker doesn't respond. | Yes, **M** (identity) |
| **Scribbr** (43.22) | ✅ (on the second try) | ✅ | ✅ | The first install was "terminated" by a dropped download, and the installer doesn't retry. Sign-in uses `launchWebAuthFlow`. | Retry **S**, identity **M** |
| **NordVPN** (6.3.0) | ✅ | ✅ (consent screen; "Access to extension API denied" in console) | ✅ | **`chrome.proxy` is a stub:** `settings.set` returns OK, but traffic does **not** go through the proxy (verified with a dead proxy). It would show "connected" while you are unprotected. Proxy authentication (`webRequest.onAuthRequired`) also never fires. | **L.** Map `chrome.proxy` to `session.setProxy` and proxy auth to Electron's `login` event. **Block it until then** |
| **Clean YouTube** (1.9.10) | ✅ | ✅ | ✅ (its hide-Shorts/comments attributes applied on youtube.com) | Nothing seen | — |

The last four are the extensions installed in your Vivaldi.

### `chrome.*` APIs inside extension service workers (Bitwarden, Dark Reader, Grammarly, NordVPN, React DevTools)

- **Present:** `runtime` (incl. `connectNative` / `sendNativeMessage`), `storage` (incl. `session`), `tabs`, `windows`, `action`, `scripting`, `alarms`, `contextMenus`, `notifications`, `webNavigation`, `cookies`, `downloads`, `management`, `privacy`, `permissions`, `commands`, `webRequest`, `offscreen`.
- **Present, but only the listed calls:** `chrome.tabs` and `chrome.webNavigation` are partial. `commands.onCommand` is not implemented, so extension keyboard shortcuts don't work.
- **Missing everywhere:** `identity`, `sidePanel`, `fontSettings`, `power`. `declarativeNetRequest` appears only for NordVPN and is untested.
- **Present but not functional:** `proxy` (stub, see NordVPN).
- **Electron reports these permissions as "unknown"** but the library adds them back: `contextMenus`, `notifications`, `webNavigation`, `privacy`, `downloads`, `cookies`.

### Native messaging (1Password, Bitwarden biometrics)

- The library implements it like Chrome: it reads host manifests from Chrome's `NativeMessagingHosts` folders (plus the app's own), checks `allowed_origins`, and spawns the host.
- **Verified end to end** with a harmless echo host registered only in the throwaway profile: 1Password's context connected, the host saw `chrome-extension://aeblfdkhhhdcdjpifhhbdiojplfjncoa/` as the caller, and the reply arrived.
- **Bug:** a missing host fails silently (no `onDisconnect`, no `lastError`), so an extension can't tell the desktop app is absent.
- **For 1Password specifically:** the desktop app installs its host manifest into Chrome's folder, which the library already reads. 1Password also verifies the connecting browser's code signature, so this needs a signed Lumen (Phase 8) and probably adding Lumen as a browser in 1Password's settings. Untested here because the desktop app isn't installed.

## Cross-cutting problems (what an implementation must solve)

1. **`webRequest` conflict.** "Usage of Electron's `webRequest` API will prevent `chrome.webRequest` listeners from being called." Verified: an extension's listener got 0 calls with an app listener on the session, and 1 without. Lumen needs its listeners (ad blocker, client hints, Accept-CH, DNT).
   - **Fix:** Lumen keeps ownership and dispatches each event to registered extension listeners (blocking ones included, under a time budget). **M–L.**
2. **One session per Space.** Extensions bind to a session, and Lumen gives each Space its own. So each Space needs its own `ElectronChromeExtensions` instance and its own copy of each loaded extension, and **extension state is per Space**: you'd unlock Bitwarden once per Space.
   - **Options:** (a) accept per-Space state (consistent with per-Space cookies; offer "install to all Spaces"), or (b) choose which Spaces get which extensions. **Recommend (a)**, with per-Space toggles.
3. **Private Spaces get no extensions.** Electron doesn't support extensions in non-persistent sessions. This matches Chrome's incognito default.
4. **Popups use a frameless `BrowserWindow`**, which breaks Lumen's "only `WebContentsView` + `BaseWindow`" rule. Lumen should host popups itself: a `WebContentsView` in the extension's session, loading `chrome-extension://id/popup.html`, above the overlay like Peek, sized to the popup's preferred size (Chrome caps it at 800×600). **M.**
5. **The toolbar element** (`<browser-action-list>`) would put the library's code and a `crx://` protocol inside Lumen's UI renderer. Instead, main should read the action state (icon, title, badge, popup) and send it over our own typed IPC. **M.**
6. **Missing APIs:**
   - `identity.launchWebAuthFlow`: a sign-in window that catches the `https://<id>.chromiumapp.org/` redirect. Needed by Grammarly, Scribbr and Tone Generator. **M.**
   - `sidePanel`: could map onto Lumen's right panel, which is a natural fit. **M.**
   - `fontSettings`: **S.**
   - `commands.onCommand`: **S–M**, rebindable ⌘ combos only.
7. **A service-worker startup race:** `chrome.windows` is missing at first evaluation (1Password). Fix in the library and upstream it. **S–M.**
8. **Installs:** the CRX installer doesn't retry dropped downloads. **S.** `updateExtensions()` should run daily. **S.**

## Proposal: how extensions fit Lumen's UI (not built; for your approval)

- **One quiet entry point.** A Lucide "blocks" icon in the sidebar header, next to the site-info shield, at the same size and weight. Clicking it opens a popover in the overlay layer, styled like site info. It lists installed extensions for this Space (icon, name, badge), each with a pin toggle and "Manage…".
- **Pinned icons** (at most 3) sit in that header row as 16 px icons at reduced opacity until hover, with badges as tiny accent dots or short text. Nothing appears unless you pin it, so a fresh install leaves the look unchanged.
- **Popups** open as floating cards anchored to the icon, in the overlay layer like Peek, with the same radius, shadow and scrim. Esc or a click away closes them.
- **Settings → Extensions** (new category):
  - the list, with on/off per Space, remove, details (version, permissions), "Check for updates"
  - "Add from Chrome Web Store", where you paste a store link or ID
  - no built-in store browsing at first, because that means injecting the library's preload into chromewebstore.google.com
- **Install permission prompt.** Before anything installs, a card in the overlay states what the extension can do, in plain words ("Read and change all your data on all websites", "Talk to the 1Password app on this Mac"). Install and Cancel, never silent. Runtime `chrome.permissions.request` uses the same card. Later, Chrome-style site access per extension: on click, on this site, on all sites.
- **Context-menu items** from extensions go in one submenu in Lumen's page context menu. `sidePanel` extensions open in the right panel.
- **No new shortcuts by default**; extension commands map to rebindable ⌘ combos only.

## Security: keeping extensions away from `browserAPI` and Lumen's internals

1. **Session separation is the main wall.** Extensions are loaded only into Space sessions (`persist:space-*`, never private ones, and not `persist:panels` unless you want them in web panels). Lumen's own UI (chrome, overlay, panel frame, `lumen://` pages) runs in the default session and `persist:lumen-internal`, where **no extension is ever loaded**.
   - So no content script can match our UI, and no extension page or worker exists in a session where `window.browserAPI` lives.
   - Enforced by one function that is the only caller of `loadExtension`, with a unit test, and an e2e test that `session.defaultSession.extensions.getAllExtensions()` and the internal partition's are empty.
2. **`browserAPI` is only exposed** by Lumen's UI preload, which only Lumen's UI views get. Main already checks UI senders (`isUiSender`). Add an explicit deny: any IPC from a web-session `WebContents` or a `chrome-extension://` sender is rejected before validation (test it).
3. **The library's preload** registers on Space sessions and runs in every frame, but only injects `chrome.*` into `chrome-extension://` pages and extension workers. Plain web pages get nothing.
   - Keep `tests/e2e/security.spec.ts` green, and extend it: a web page in an extension-enabled Space must still see exactly the globals of a no-preload page.
4. **The tab and window APIs only see what we register.** `chrome.tabs`, `chrome.windows` and `chrome.scripting` only know `WebContents` added with `addTab`, which will be web tabs only, never overlay, panel frame, Peek internals or `lumen://` pages. `createTab` and `removeTab` go through Lumen's model, so extensions can't create privileged views.
5. **The library's `crx-msg-remote` channel** lets a renderer address another session by name, for handlers marked `allowRemote` (toolbar state). We won't use `<browser-action-list>`, so Lumen removes that handler (`ipcMain.removeHandler('crx-msg-remote')`) right after setup. That also stops cross-Space reach.
6. **No `chrome.debugger`.** Lumen's Chrome identity uses `webContents.debugger` on tabs. The library doesn't implement `chrome.debugger`, and Lumen must never add it, so extensions can't attach to a tab or change its identity.
7. **Native messaging** only launches hosts whose manifest names the extension in `allowed_origins`. Lumen will also show the permission card the first time an extension talks to a desktop app, and keep a per-extension allow list.
8. **What extensions can still do by design:** read and change pages on sites they're granted, exactly as in Chrome. That's what the install-time card and per-site access are for.

## Suggested plan (for approval)

- **7a. Infrastructure (M):** per-Space loading, Lumen-hosted popups (`WebContentsView`), the extensions menu and pinned icons, Settings → Extensions, install from a store link or ID with the permission card, daily updates, and the security tests above.
- **7b. Compatibility (M–L):** the `webRequest` dispatcher, `identity.launchWebAuthFlow`, the service-worker `chrome.windows` fix (1Password), `chrome.permissions` prompts, and `sidePanel` → right panel. Mark NordVPN-style proxy extensions unsupported until `chrome.proxy` is real.
- **7c. Optional:** native messaging consent and 1Password desktop integration (after Phase 8 signing), and `fontSettings` / `commands`.
