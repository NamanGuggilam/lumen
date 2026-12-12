import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseZenState, ZEN_DIR, ZEN_FILE, ZEN_NOTIFICATION, ZEN_PULLS_FILE, zenPullLine, zenStateText, type ZenState } from '../shared/zen'
import { memoryCipher, safeStorageCipher } from './passwords/cipher'
import { app, BrowserWindow, components, session, systemPreferences } from 'electron'
import { join } from 'node:path'
import { BrowserWindowController } from './browserWindow'
import { PaletteIndexer } from './palette/indexer'
import { SuggestionService } from './palette/suggest'
import { cleanUserAgent, reduceChromeUA } from './compat/userAgent'
import { urlForOpenedFile } from './externalFiles'
import { applyAppIcon, appIconDir, currentAppIcon } from './appIcon'
import { applyChromeIdentity } from './compat/uaOverride'
import { systemAcceptLanguages } from './compat/languages'
import { profileRegistry, setProfileRegistry } from './profiles/registry'
import { clearAcceptCh, configureSessionUserAgent } from './compat/requestHeaders'
import { INTERNAL_PARTITION } from './views/liveTab'
import { chromeHints } from './compat/clientHints'
import { ContentBlocker, chooseDirectory, clearBrowsingData, configureDownloads, rangeStart } from './privacy'
import { PermissionStore } from './privacy/permissions'
import { PermissionManager } from './privacy/permissionManager'
import { originOf } from '../shared/permissions'
import { requestRuntimePermission, setPermissionPromptSink } from './extensions/permissionBroker'
import { installExtensionCompat } from './extensions/compat'
import { getSession, getUaPolicy, isWebSession, refreshRequestHeaders, setPermissionManager, setSessionHooks, setUaPolicy } from './sessions'
import { AppCore } from './core'
import { ExtensionsService, onExtensionsReady, setExtensionPermissionRequester } from './extensions/service'
import { ExtensionsRepo } from './extensions/repo'
import { setExtensionsApi } from './extensions/api'
import { registerIpc } from './ipc'
import { buildMenu } from './menu'
import { ShortcutDispatcher } from './shortcuts'
import { installCertificateHandler } from './net/certGate'
import { handleChildProcessGone } from './net/uiRecovery'
import { DownloadManager } from './downloads/manager'
import { DownloadsRepo } from './downloads/repo'
import { downloadHandlers } from './downloads/handlers'
import { DOWNLOAD_PUSH_MS } from '../shared/downloads'
import { WELCOME_URL } from '../shared/onboarding'

if (process.env.LUMEN_USER_DATA) app.setPath('userData', process.env.LUMEN_USER_DATA)
// Tests never open the real camera or microphone: Chromium's built-in fake devices stand in.
if (process.env.LUMEN_TEST) app.commandLine.appendSwitch('use-fake-device-for-media-stream')

// Sites sniff "Electron/" and the app name to block embedded browsers; present as plain Chrome.
// Reduced form ("Chrome/156.0.0.0"), exactly what Google Chrome sends.
app.userAgentFallback = reduceChromeUA(cleanUserAgent(app.userAgentFallback, [app.getName(), 'Lumen', 'Electron']))
const chromeHintsPayload = chromeHints({
  chromeVersion: process.versions.chrome,
  platform: process.platform,
  arch: process.arch,
  platformVersion: process.getSystemVersion(),
})
setUaPolicy({
  chromeUA: app.userAgentFallback,
  platform: process.platform,
  doNotTrack: () => core?.settings.privacy.doNotTrack ?? false,
  acceptChStorage: {
    load: (partition) => core?.db.kv.getRaw(`accept_ch:${partition}`) ?? null,
    save: (partition, map) => core?.db.kv.setRaw(`accept_ch:${partition}`, map),
  },
  hints: chromeHintsPayload,
})

// Every web page (tabs, panels, Peek, popups) gets the native Chrome identity before it can load anything:
// UA string, Sec-CH-UA* headers (incl. Accept-CH high-entropy) and navigator.userAgentData from one place.
// Lumen's own UI (default + internal partitions) is left alone.
app.on('web-contents-created', (_e, wc) => {
  if (isWebSession(wc.session)) {
    applyChromeIdentity(wc, { userAgent: app.userAgentFallback, hints: chromeHintsPayload, platform: process.platform, acceptLanguage: systemAcceptLanguages() }, (m) => console.warn(m))
    // Now Playing: Chromium's own "this page is making sound" covers players the media preload can't see.
    wc.on('audio-state-changed', (e) => {
      for (const w of windows) {
        const src = w.mediaSourceFor(wc.id)
        if (src) return w.media.setAudible(src.source, e.audible, src.title)
      }
    })
  }
})

process.on('uncaughtException', (err) => console.error('[main] uncaught', err))
process.on('unhandledRejection', (err) => console.error('[main] unhandled rejection', err))

const windows = new Set<BrowserWindowController>()

// Certificates: reject by default; only the warning page's "Proceed anyway" can allow one (session, in memory).
installCertificateHandler()
// A GPU (or other child) process dying must not take the window down: log it and repaint.
app.on('child-process-gone', (_e, details) => handleChildProcessGone(details, () => windows.forEach((w) => w.repaintAll())))

const focused = () => [...windows].find((w) => w.win.isFocused()) ?? [...windows][0] ?? null

/** ~/Library/Application Support/DeskZen/state.json (shared/zen.ts). */
const zenFile = (): string => join(app.getPath('appData'), ZEN_DIR, ZEN_FILE)
function readZen(): ZenState {
  try {
    return parseZenState(readFileSync(zenFile(), 'utf8'))
  } catch {
    return parseZenState(null) // no file: off
  }
}
function publishZen(on: boolean): void {
  try {
    mkdirSync(dirname(zenFile()), { recursive: true })
    writeFileSync(zenFile(), zenStateText(on, Date.now()))
    if (process.platform === 'darwin') systemPreferences.postNotification(ZEN_NOTIFICATION, {}, true)
  } catch (err) {
    console.error('[zen] could not publish the state', err)
  }
}

function logZenPull(what: string, now: number): void {
  try {
    mkdirSync(dirname(zenFile()), { recursive: true })
    appendFileSync(join(dirname(zenFile()), ZEN_PULLS_FILE), zenPullLine(now, what))
  } catch (err) {
    console.error('[zen] could not log a pull', err)
  }
}

let core: AppCore
const shortcuts = new ShortcutDispatcher(process.platform, (id) => focused()?.run(id))
shortcuts.setHoldHandler((id, phase, repeat) => focused()?.edgeKey(id, phase, repeat))
shortcuts.setContextCheck((id, wc) => id === 'peek.expand' && [...windows].some((w) => w.peek.webContents() === wc))

function createWindow(): BrowserWindowController {
  const w = new BrowserWindowController({ core, shortcuts, onClosed: () => windows.delete(w) })
  windows.add(w)
  return w
}

/**
 * castLabs Electron (ECS): the Widevine CDM is a component downloaded on first launch and
 * auto-updated. Wait briefly so DRM sites work immediately, but never block startup on the
 * network: installation continues in the background past the timeout.
 */
async function prepareWidevine(maxWaitMs = 3000): Promise<void> {
  if (!components) return // stock Electron: no component updater
  const ready = components
    .whenReady([])
    .then((r) => console.log('[widevine]', r.map((c) => `${c.id}:${c.status}`).join(', ') || 'no components'))
    .catch((e) => console.error('[widevine] install failed', e))
  await Promise.race([ready, new Promise((r) => setTimeout(r, maxWaitMs))])
}

let blocker: ContentBlocker | null = null
/** Every web session Lumen owns: each profile plus the in-memory partitions of private Spaces. */
const allPartitions = (): string[] => [...new Set([...core.profiles.list().map((p) => p.partition), ...core.model.spaces.filter((s) => s.private).map((s) => s.partition)])]
let downloads!: DownloadManager
/** LUMEN_TEST only: suggestion URLs the (stubbed) service tried to fetch. */
const suggestFetches: string[] = []

// ── Links opened from other apps land in the Inbox (default-browser behaviour) ──
// macOS sends 'open-url' (possibly before ready); Windows/Linux start a second instance with the URL in argv.
const pendingExternal: { url: string; fromFile: boolean }[] = []
const isWebUrl = (u: string) => /^https?:\/\//i.test(u)
/** http(s) links from other apps, and file:// URLs Lumen built itself for files opened with it (open-file). */
function openExternal(url: string, fromFile = false): void {
  if (!isWebUrl(url) && !(fromFile && url.startsWith('file://'))) return
  if (!core || windows.size === 0) {
    pendingExternal.push({ url, fromFile })
    return
  }
  core.openExternal(url)
  const w = focused()
  if (w) {
    if (w.win.isMinimized()) w.win.restore()
    w.win.show()
    w.win.focus()
  }
}
app.on('open-url', (event, url) => {
  event.preventDefault()
  openExternal(url)
})
// Finder / other apps opening an .html or .webloc with Lumen (Info.plist document types). Can arrive before ready.
app.on('open-file', (event, path) => {
  event.preventDefault()
  const url = urlForOpenedFile(path)
  if (url) openExternal(url, true)
})
if (!process.env.LUMEN_TEST) {
  if (!app.requestSingleInstanceLock()) app.quit()
  else
    app.on('second-instance', (_e, argv) => {
      const url = argv.find(isWebUrl)
      if (url) openExternal(url)
      else focused()?.win.focus()
    })
}

void app.whenReady().then(async () => {
  await prepareWidevine()
  // Lumen's own UI also makes requests sites see (the sidebar loads favicons; internal pages too), so those
  // sessions send the same Chrome UA and client hints as web pages. They get no ad blocker, downloads or permissions.
  const ua = getUaPolicy()
  if (ua)
    for (const s of [session.defaultSession, session.fromPartition(INTERNAL_PARTITION)]) {
      configureSessionUserAgent(s, ua)
      s.setUserAgent(s.getUserAgent(), systemAcceptLanguages())
    }
  // Ad & tracker blocking (network-level, per session; lists cached in userData, never blocks startup).
  blocker = new ContentBlocker({ cacheDir: join(app.getPath('userData'), 'adblock') })
  setSessionHooks((s, partition) => {
    blocker?.attach(s)
    configureDownloads(s, () => core.settings, { defaultDirectory: () => app.getPath('downloads'), partition, onItem: (item, p) => downloads.track(item, p) })
  })
  core = new AppCore({
    userDataDir: app.getPath('userData'),
    startUrl: process.env.LUMEN_START_URL,
    // Saved passwords: the macOS Keychain in the app; tests use an in-memory key (no Keychain prompt).
    passwordCipher: process.env.LUMEN_TEST ? memoryCipher() : safeStorageCipher(),
    // Packaged: Contents/Resources/bin (extraResources); dev: <repo>/resources/bin (scripts/build-native.mjs).
    // Zen from the browser: write the shared state file and tell the rest of the Mac (never in tests).
    publishZen: process.env.LUMEN_TEST ? undefined : publishZen,
    logZenPull: process.env.LUMEN_TEST ? undefined : logZenPull,
    calendarHelperPath: app.isPackaged ? join(process.resourcesPath, 'bin', 'lumen-calendar') : join(app.getAppPath(), 'resources', 'bin', 'lumen-calendar'),
  })
  core.launch()
  core.calendar.start()
  // Zen: one switch for the whole Mac (the Ledge dock app owns it). Read it at launch and whenever it changes.
  // Tests never read the real file: they call core.setZen() directly.
  if (!process.env.LUMEN_TEST) {
    core.setZen(readZen())
    if (process.platform === 'darwin') systemPreferences.subscribeNotification(ZEN_NOTIFICATION, () => core.setZen(readZen()))
  }
  // Profiles (Phase 7): the real registry (SQLite-backed; Spaces point at a profile, panels use Personal).
  setProfileRegistry(core.profiles)
  // chrome.permissions.request prompts go to the active window's overlay (the UI draws the card).
  setPermissionPromptSink((p) => {
    const w = focused()
    if (!w) return false
    w.pushExtensionPermission(p)
  })
  const permissionStore = new PermissionStore(core.db.raw)
  setPermissionManager(new PermissionManager(permissionStore, (wcId) => [...windows].map((w) => w.permissions).find((p) => p.ownsContents(wcId)) ?? null))

  // Download list: SQLite for persistent partitions, memory only for private Spaces.
  downloads = new DownloadManager({
    store: new DownloadsRepo(core.db.raw),
    redownload: (url, partition) => getSession(partition).downloadURL(url),
    onChange: (payload) => {
      for (const w of windows) w.pushDownloads(payload)
    },
    throttleMs: DOWNLOAD_PUSH_MS,
  })
  core.model.onChange(() => {
    const byId = new Map(core.model.spaces.map((s) => [s.id, s.partition]))
    downloads.pruneVolatile(new Set(core.model.tabs.map((t) => byId.get(t.spaceId)).filter((p): p is string => !!p)))
  })

  // A deleted private Space takes its cookies, storage and cache with it (the partition is in-memory anyway).
  core.onPrivateSpaceRemoved((partition) => {
    const s = getSession(partition)
    void Promise.all([s.clearStorageData(), s.clearCache(), s.clearAuthCache()]).then(() => s.closeAllConnections())
  })

  // ⌘T palette: one app-wide index (tabs in every Space, top 10k history, archive, actions), pushed to
  // every window's overlay when it changes; the overlay ranks locally on each keystroke.
  const palette = new PaletteIndexer(core)
  core.onHistory(() => palette.markHistoryDirty())
  palette.onChange((index) => {
    for (const w of windows) w.pushPaletteIndex(index)
  })
  // Web suggestions: fetched in main without cookies (Node fetch), previous request cancelled per keystroke.
  // e2e runs never hit live search-suggestion endpoints (repeated test queries get a network bot-checked);
  // only an explicit LUMEN_E2E_GOOGLE_PROFILE run may. Unit tests cover the service with a fake fetch.
  const liveSuggest = !process.env.LUMEN_TEST || !!process.env.LUMEN_E2E_GOOGLE_PROFILE
  const suggestions = new SuggestionService({
    fetch: liveSuggest
      ? (u, init) => fetch(u, init)
      : async (u) => {
          suggestFetches.push(String(u)) // LUMEN_TEST seam: e2e asserts whether a fetch was attempted (never sent)
          return { ok: true, json: async () => [] }
        },
    settings: () => core.settings,
  })
  blocker.setEnabled(core.settings.privacy.adblock)
  blocker.setExceptions(core.settings.privacy.adblockExceptions)
  if (!process.env.LUMEN_TEST) blocker.start() // tests stay offline-deterministic

  const applyShortcuts = () => {
    shortcuts.setBindings(core.settings.shortcuts)
    buildMenu(core.settings.shortcuts, (id) => shortcuts.dispatch(id), {
      slowMotion: core.settings.developer.slowMotion,
      toggleSlowMotion: () => core.setSettings({ developer: { slowMotion: !core.settings.developer.slowMotion } }),
    })
  }
  applyShortcuts()
  // Dock icon (Settings → Appearance → App icon): on launch and on change.
  const iconDir = appIconDir(app.isPackaged, process.resourcesPath, app.getAppPath())
  const applyIcon = () => applyAppIcon(core.settings.appearance.appIcon, { platform: process.platform, dock: app.dock, dir: iconDir })
  applyIcon()
  core.onSettings((next, prev) => {
    if (next.appearance.appIcon !== prev.appearance.appIcon) applyIcon()
    if (JSON.stringify(next.shortcuts) !== JSON.stringify(prev.shortcuts) || next.developer.slowMotion !== prev.developer.slowMotion)
      applyShortcuts()
    blocker?.setEnabled(next.privacy.adblock)
    blocker?.setExceptions(next.privacy.adblockExceptions)
    if (next.privacy.doNotTrack !== prev.privacy.doNotTrack) refreshRequestHeaders()
  })

  registerIpc(core, (sender) => [...windows].find((w) => w.isUiSender(sender)) ?? null, () => windows, {
    adblockStatus: () => blocker!.status(),
    blockedOnPage: (id) => blocker?.blockedOnPage(id) ?? 0,
    // Every Lumen session: all Spaces (incl. Inbox, not-yet-opened ones), private Spaces, panels.
    clearData: (opts) =>
      clearBrowsingData(opts, {
        db: core.db,
        sessions: () => allPartitions().map((p) => getSession(p)),
      }).then(() => {
        core.historyChanged()
        if (opts.history) core.clearTrail(rangeStart(opts.range, Date.now()))
        // Client-hint opt-ins are site data too (only a full clear of cookies forgets them, like Chrome's "all time").
        if (opts.cookies && opts.range === 'all') for (const p of allPartitions()) clearAcceptCh(getSession(p))
      }),
    chooseDirectory: (w) => chooseDirectory(w.win as unknown as Electron.BrowserWindow, core.settings.downloads.directory || undefined),
    listPermissions: () => permissionStore.list(),
    setPermission: (origin, permission, decision) => {
      if (originOf(origin) === origin) permissionStore.set(origin, permission, decision)
    },
    removePermission: (origin, permission) => permissionStore.remove(origin, permission),
    eraseProfileData: async (partition) => {
      const s = getSession(partition)
      await Promise.all([s.clearStorageData(), s.clearCache(), s.clearAuthCache()])
      clearAcceptCh(s)
      core.db.kv.setRaw(`accept_ch:${partition}`, {})
    },
    clearPermissions: () => permissionStore.clear(),
  }, {
    index: () => palette.get(),
    suggest: (query) => suggestions.suggest(query),
  }, downloadHandlers(downloads))
  // TEST-ONLY: stand-in extensions service for the UI e2e (drop with src/main/extensions/fakeApi.ts when the core lands).
  if (process.env.LUMEN_TEST && process.env.LUMEN_FAKE_EXTENSIONS) void import('./extensions/fakeApi').then((m) => m.installFakeExtensions())
  if (process.env.LUMEN_GALLERY) return openGallery()
  // Chrome extensions (Phase 7): per-profile instances, loaded only into profile sessions.
  // 7b compatibility attaches to each profile's extension instance before any extension loads
  // (preload order: compat pre, library, compat post). Runtime chrome.permissions requests go to the broker.
  onExtensionsReady((ext, ses, profileId) => {
    const partition = profileRegistry().get(profileId)?.partition
    installExtensionCompat(ext, ses, {
      profileId,
      partition,
      openSidePanel: (r) => focused()?.showExtensionPanel(r.url, r.title, r.partition ?? partition ?? ''),
      // Test seams only (never set in normal runs).
      ...(process.env.LUMEN_TEST && process.env.LUMEN_NATIVE_HOST_DIRS ? { nativeHostDirs: process.env.LUMEN_NATIVE_HOST_DIRS.split(':') } : {}),
      ...(process.env.LUMEN_TEST && process.env.LUMEN_EXT_WR_BUDGET_MS ? { webRequestBudgetMs: Number(process.env.LUMEN_EXT_WR_BUDGET_MS) } : {}),
    })
  })
  setExtensionPermissionRequester((_profileId, extension, request) => requestRuntimePermission(extension, request))
  const extensions = new ExtensionsService({
    repo: new ExtensionsRepo(core.db.raw),
    root: join(app.getPath('userData'), 'extensions'),
    core,
    sessionFor: (partition) => getSession(partition),
    windows: () => windows,
  })
  setExtensionsApi(extensions)
  if (process.env.LUMEN_TEST) (globalThis as Record<string, unknown>).__lumen = { appIcon: currentAppIcon, windows, focused, core, blocker, downloads, extensions, suggestFetches }
  createWindow()
  extensions.start({ updates: !process.env.LUMEN_TEST })
  // First run (or "Show again"): a calm welcome page in its own tab. Tests skip it unless LUMEN_ONBOARDING=1.
  if (!core.settings.startup.onboardingDone && (!process.env.LUMEN_TEST || process.env.LUMEN_ONBOARDING === '1')) {
    if (!core.model.tabs.some((t) => t.url === WELCOME_URL)) core.model.createTab({ url: WELCOME_URL })
    // Shown once: closing the tab or quitting mid-way never brings it back (only Settings > Show again does).
    core.setSettings({ startup: { onboardingDone: true } })
  }
  // Links that arrived during launch (or in this process's own argv on Windows/Linux).
  for (const p of [...pendingExternal.splice(0), ...process.argv.slice(1).filter(isWebUrl).map((url) => ({ url, fromFile: false }))]) openExternal(p.url, p.fromFile)

  app.on('activate', () => {
    if (windows.size === 0) createWindow()
  })
})

let shutDown = false
app.on('before-quit', () => {
  blocker?.stop()
  if (shutDown || !core) return
  shutDown = true
  core.shutdown([...windows].flatMap((w) => w.focusedTabIds()))
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

/** Dev-only design gallery (`LUMEN_GALLERY=1`): every component, light and dark. */
function openGallery(): void {
  const g = new BrowserWindow({
    width: 1440,
    height: 1000,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  })
  const url = process.env['ELECTRON_RENDERER_URL']
  if (url) void g.loadURL(`${url}/gallery.html`)
  else void g.loadFile(join(__dirname, '../renderer/gallery.html'))
}
