/**
 * Chrome extensions core (Phase 7). One ElectronChromeExtensions instance per persistent PROFILE session;
 * extensions never touch session.defaultSession, Lumen's internal partition or private (temporary) sessions.
 * `loadInto` is the only place an extension is loaded into a session.
 */
import { ipcMain, type BaseWindow, type Session, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { downloadExtension, updateExtensions } from 'electron-chrome-web-store'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { extname, join, resolve, sep } from 'node:path'
import {
  describePermissions,
  normalizeBadgeColor,
  pickIconPath,
  resolveMessage,
  type ManifestLike,
} from '../../shared/extensionPermissions'
import {
  EXTENSION_DOWNLOAD_RETRIES,
  EXTENSIONS_PUSH_MS,
  EXTENSIONS_UPDATE_INTERVAL_MS,
  MAX_PINNED_EXTENSIONS,
  PER_SPACE_UNSUPPORTED_MESSAGE,
  PRIVATE_UNSUPPORTED_MESSAGE,
  PROXY_BLOCKED_MESSAGE,
  parseWebStoreInput,
  type ExtensionAction,
  type ExtensionInfo,
  type InstallPreview,
} from '../../shared/extensions'
import type { Profile } from '../../shared/profiles'
import type { Rect } from '../../shared/ipc'
import type { ExtensionsApi } from './api'
import { blockedReasonFor, canLoadInto, newestVersionDir, profileDirName, withRetry, setAllowManifestV2ForTests } from './policy'
import { respondExtensionPermission } from './permissionBroker'
import { lastPopupRequest, openExtensionPopup } from './popupHost'
import type { ExtensionsRepo } from './repo'
import { setTabSyncHandler } from './tabHook'
import { profileRegistry } from '../profiles/registry'
import { INTERNAL_PARTITION } from '../views/liveTab'
import type { BrowserWindowController } from '../browserWindow'
import type { AppCore } from '../core'

/** Downloads an extension package into `<dir>/<id>/<version>_0` and returns that path. */
export type PackageSource = (id: string, dir: string) => Promise<string>

export interface ExtensionsServiceDeps {
  repo: ExtensionsRepo
  /** userData/extensions */
  root: string
  core: AppCore
  sessionFor: (partition: string) => Session
  windows: () => Iterable<BrowserWindowController>
  source?: PackageSource
  now?: () => number
}

interface Instance {
  profile: Profile
  session: Session
  ext: ElectronChromeExtensions
}

/** What the library keeps private; read only (and `activateClick` replaced) in this file. */
interface BrowserActionInternals {
  actionMap: Map<string, { title?: string; text?: string; color?: unknown; popup?: string; icon?: IconDetails; tabs: Record<number, Partial<{ title: string; text: string; color: unknown; popup: string; icon: IconDetails }>> }>
  getPopupUrl(extensionId: string, tabId: number): string | undefined
  activateClick: (details: { extensionId: string; tabId: number; anchorRect: Rect }) => void
  onUpdate: () => void
}
interface IconDetails {
  path?: string | Record<string, string>
  imageData?: string | Record<string, string>
}
interface ExtInternals {
  api: { browserAction: BrowserActionInternals; tabs: { getTabDetails(tab: WebContents): unknown } }
  ctx: {
    router: { delegate?: { onRemoteMessage?: unknown }; sendEvent(id: string, event: string, ...args: unknown[]): void }
    store: {
      tabToWindow: WeakMap<WebContents, BaseWindow>
      getActiveTabOfCurrentWindow(): WebContents | undefined
      getTabById(id: number): WebContents | undefined
    }
  }
}
const internals = (e: ElectronChromeExtensions): ExtInternals => e as unknown as ExtInternals

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }

/** Remove the library's cross-session channel (we never use <browser-action-list>) and kill its worker twin. */
export function lockDownRemoteChannel(ext: ElectronChromeExtensions): void {
  ipcMain.removeHandler('crx-msg-remote')
  const delegate = internals(ext).ctx.router.delegate
  // Service workers register `delegate.onRemoteMessage` as their own handler when they start: make that inert too.
  if (delegate) delegate.onRemoteMessage = async () => { throw new Error('remote extension messaging is disabled in Lumen') }
}

type ReadyHook = (ext: ElectronChromeExtensions, session: Electron.Session, profileId: string) => void
const readyHooks: ReadyHook[] = []
const instancesForHooks: { ext: ElectronChromeExtensions; session: Session; profileId: string }[] = []
/** Compatibility seam: called whenever a profile's ElectronChromeExtensions exists (also for ones already created). */
export function onExtensionsReady(hook: ReadyHook): void {
  readyHooks.push(hook)
  for (const i of instancesForHooks) hook(i.ext, i.session, i.profileId)
}

/** Runtime chrome.permissions.request decisions (set by the permission broker); default is deny. */
type PermissionRequester = (profileId: string, extension: Electron.Extension, permissions: { permissions?: string[]; origins?: string[] }) => Promise<boolean>
let permissionRequester: PermissionRequester = async () => false
export function setExtensionPermissionRequester(fn: PermissionRequester): void {
  permissionRequester = fn
}

export class ExtensionsService implements ExtensionsApi {
  private readonly instances = new Map<string, Instance>() // profile id
  private readonly bySession = new Map<Session, Instance>()
  private readonly tracked = new WeakSet<WebContents>()
  private readonly selected = new WeakMap<BaseWindow, number>()
  private readonly staged = new Map<string, { path: string; stagingRoot: string; manifest: ManifestLike; timer: NodeJS.Timeout }>()
  private readonly iconCache = new Map<string, string | null>()
  private readonly pushTimers = new Map<string, NodeJS.Timeout>()
  private source: PackageSource
  private updateTimer: NodeJS.Timeout | null = null

  constructor(private readonly deps: ExtensionsServiceDeps) {
    this.source = deps.source ?? ((id, dir) => downloadExtension(id, dir))
  }

  // ── lifecycle ───────────────────────────────────────────────────────────────

  /** Create instances for profiles that already have installs; wire tab tracking and the daily update check. */
  start(opts: { updates: boolean }): void {
    this.cleanStaging()
    setTabSyncHandler((w) => this.syncTabs(w))
    for (const p of profileRegistry().list()) this.adoptDisk(p.id)
    for (const p of profileRegistry().list()) if (this.deps.repo.list(p.id).length > 0) void this.ensureInstance(p.id)
    if (opts.updates) {
      this.updateTimer = setInterval(() => void this.checkUpdates().catch(() => {}), EXTENSIONS_UPDATE_INTERVAL_MS)
      this.updateTimer.unref()
    }
  }

  stop(): void {
    if (this.updateTimer) clearInterval(this.updateTimer)
    setTabSyncHandler(null)
  }

  /** Test seam: where packages come from (fixtures instead of the Web Store). */
  setPackageSource(source: PackageSource): void {
    this.source = source
  }

  /** Test seam: serve packages from local unpacked fixture folders keyed by extension id. */
  useFixtures(map: Record<string, string>): void {
    this.source = async (id, dir) => {
      const from = map[id]
      if (!from) throw new Error(`no fixture for ${id}`)
      const manifest = JSON.parse(readFileSync(join(from, 'manifest.json'), 'utf8')) as ManifestLike
      const dest = join(dir, id, `${manifest.version}_0`)
      mkdirSync(join(dir, id), { recursive: true })
      cpSync(from, dest, { recursive: true })
      return dest
    }
  }

  /** Test seam (LUMEN_TEST only): allow Manifest V2 fixtures. */
  allowManifestV2ForTests(on: boolean): void {
    setAllowManifestV2ForTests(on)
  }

  /** Test seam: the last popup the (minimal) popup host was asked to open. */
  lastPopup(): { extensionId: string; url: string; anchor: Rect; windowId: number; sameSession: boolean } | null {
    const r = lastPopupRequest()
    if (!r) return null
    return { extensionId: r.extensionId, url: r.url, anchor: r.anchor, windowId: r.windowId, sameSession: this.bySession.has(r.session) }
  }

  /** Test seam: sessions that have an extensions instance. */
  instanceSessions(): { profileId: string; session: Session }[] {
    return [...this.instances.values()].map((i) => ({ profileId: i.profile.id, session: i.session }))
  }

  private profileDir(profileId: string): string {
    return join(this.deps.root, profileDirName(profileId))
  }

  private stagingDir(): string {
    return join(this.deps.root, '_staging')
  }

  private cleanStaging(): void {
    try {
      rmSync(this.stagingDir(), { recursive: true, force: true })
    } catch {
      /* best effort */
    }
  }

  // ── instances ───────────────────────────────────────────────────────────────

  private async ensureInstance(profileId: string): Promise<Instance | null> {
    const existing = this.instances.get(profileId)
    if (existing) return existing
    const profile = profileRegistry().get(profileId)
    if (!profile) return null
    const partitions = profileRegistry().list().map((p) => p.partition)
    if (!canLoadInto(profile.partition, partitions, INTERNAL_PARTITION)) return null
    const session = this.deps.sessionFor(profile.partition)
    const inst = { profile, session } as Instance
    inst.ext = this.createExtensions(inst)
    this.instances.set(profile.id, inst)
    this.bySession.set(session, inst)
    lockDownRemoteChannel(inst.ext)
    this.hookActionUpdates(inst)
    instancesForHooks.push({ ext: inst.ext, session, profileId: profile.id })
    for (const h of readyHooks) h(inst.ext, session, profile.id)
    await this.loadProfile(inst)
    for (const w of this.deps.windows()) this.syncTabs(w)
    this.schedulePush(profile.id)
    return inst
  }

  private createExtensions(inst: Instance): ElectronChromeExtensions {
    const pickWindow = (windowId?: number): BrowserWindowController | undefined => {
      const all = [...this.deps.windows()]
      return all.find((w) => w.win.id === windowId) ?? all.find((w) => w.win.isFocused()) ?? all[0]
    }
    const { core } = this.deps
    const spaceFor = () => {
      const active = core.model.getSpace(core.model.activeSpaceId ?? '')
      if (active?.partition === inst.profile.partition) return active
      return core.model.spaces.find((s) => s.partition === inst.profile.partition)
    }
    const ownerOf = (wc: WebContents): { w: BrowserWindowController; tabId: string } | null => {
      for (const w of this.deps.windows())
        for (const id of w.views.liveIds()) if (w.views.get(id)?.wc === wc) return { w, tabId: id }
      return null
    }
    const create = async (details: { url?: string; active?: boolean; windowId?: number }): Promise<[WebContents, BaseWindow]> => {
      const w = pickWindow(details.windowId)
      const space = spaceFor()
      if (!w || !space) throw new Error('No window or Space available for this extension')
      const tab = core.model.createTab({ url: details.url ?? core.settings.startup.homeUrl, spaceId: space.id, activate: details.active !== false })
      const lt = w.views.get(tab.id) ?? w.ensureLiveTab(tab.id)
      if (!lt) throw new Error('Could not open the tab')
      return [lt.wc, w.win]
    }
    return new ElectronChromeExtensions({
      session: inst.session,
      createTab: create,
      selectTab: (wc) => {
        const o = ownerOf(wc)
        if (o && core.model.activeTabId !== o.tabId) core.model.activateTab(o.tabId)
      },
      removeTab: (wc) => {
        // Also fires when a view is merely destroyed (discarded); only an explicit chrome.tabs.remove on a live tab closes it.
        if (wc.isDestroyed()) return
        const o = ownerOf(wc)
        if (o) o.w.closeTab(o.tabId, 'close')
      },
      // Lumen has no popup windows: a "new window" becomes tabs in the current window.
      createWindow: async (details) => {
        const urls = Array.isArray(details.url) ? details.url : details.url ? [details.url] : [undefined]
        let w: BaseWindow | undefined
        for (const url of urls) w = (await create({ url, active: true }))[1]
        return w as BaseWindow
      },
      removeWindow: () => {
        /* extensions cannot close Lumen windows */
      },
      requestPermissions: async (extension, permissions) => {
        const asked = permissions as { permissions?: string[]; origins?: string[] }
        if (asked.permissions?.includes('proxy')) return false
        return permissionRequester(inst.profile.id, extension, asked)
      },
    })
  }

  /** Route every popup/click through Lumen (never the library's BrowserWindow popup) and push on action changes. */
  private hookActionUpdates(inst: Instance): void {
    const ba = internals(inst.ext).api.browserAction
    const orig = ba.onUpdate.bind(ba)
    ba.onUpdate = () => {
      orig()
      this.schedulePush(inst.profile.id)
    }
    ba.activateClick = (details) => {
      const tab = details.tabId >= 0 ? internals(inst.ext).ctx.store.getTabById(details.tabId) : internals(inst.ext).ctx.store.getActiveTabOfCurrentWindow()
      void this.activateOn(inst, details.extensionId, tab, details.anchorRect)
    }
  }

  // ── loading (the only loadExtension call site) ──────────────────────────────

  private async loadInto(inst: Instance, dir: string): Promise<Electron.Extension> {
    const partitions = profileRegistry().list().map((p) => p.partition)
    if (!canLoadInto(inst.profile.partition, partitions, INTERNAL_PARTITION)) throw new Error('Extensions can only load into a profile session')
    const manifest = readManifest(dir)
    const reason = manifest ? blockedReasonFor(manifest) : 'Missing manifest'
    if (reason) throw new Error(reason)
    const ext = await inst.session.extensions.loadExtension(dir)
    if (ext.manifest.manifest_version === 3 && ext.manifest.background?.service_worker) {
      void inst.session.serviceWorkers.startWorkerForScope(`chrome-extension://${ext.id}`).catch(() => {})
    }
    return ext
  }

  /** Rows for extensions that exist on disk but not in the DB (restored folders) are adopted so they are listed. */
  private adoptDisk(profileId: string): void {
    const dir = this.profileDir(profileId)
    if (!existsSync(dir)) return
    for (const id of readdirSync(dir)) {
      if (/^[a-p]{32}$/.test(id) && this.installDir(profileId, id) && !this.deps.repo.get(profileId, id)) this.deps.repo.add(profileId, id, this.now())
    }
  }

  private installDir(profileId: string, id: string): string | null {
    const base = join(this.profileDir(profileId), id)
    if (!existsSync(base)) return null
    const names = readdirSync(base).filter((n) => existsSync(join(base, n, 'manifest.json')))
    const newest = newestVersionDir(names)
    return newest ? join(base, newest) : null
  }

  /** Load every enabled, allowed extension of the profile. Blocked ones (proxy) are never loaded. */
  private async loadProfile(inst: Instance): Promise<void> {
    for (const row of this.deps.repo.list(inst.profile.id)) {
      if (!row.enabled) continue
      const dir = this.installDir(inst.profile.id, row.extensionId)
      if (!dir) continue
      const m = readManifest(dir)
      if (!m || blockedReasonFor(m)) continue
      if (inst.session.extensions.getExtension(row.extensionId)) continue
      try {
        await this.loadInto(inst, dir)
      } catch (e) {
        console.error(`[extensions] could not load ${row.extensionId}`, e)
      }
    }
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  // ── tabs: only real web tabs are visible to extensions ──────────────────────

  syncTabs(w: BrowserWindowController): void {
    if (this.instances.size === 0 || w.win.isDestroyed()) return
    for (const id of w.views.liveIds()) {
      const lt = w.views.get(id)
      if (!lt || lt.internal || lt.wc.isDestroyed()) continue // Lumen's own lumen:// pages are never exposed
      const inst = this.bySession.get(lt.wc.session)
      if (!inst || this.tracked.has(lt.wc)) continue
      this.tracked.add(lt.wc)
      inst.ext.addTab(lt.wc, w.win)
    }
    const active = w.activeLive()
    if (active && !active.internal && !active.wc.isDestroyed() && this.tracked.has(active.wc) && this.selected.get(w.win) !== active.wc.id) {
      this.selected.set(w.win, active.wc.id)
      this.bySession.get(active.wc.session)?.ext.selectTab(active.wc)
    }
  }

  // ── ExtensionsApi ───────────────────────────────────────────────────────────

  list(profileId: string): ExtensionInfo[] {
    const inst = this.instances.get(profileId)
    return this.deps.repo
      .list(profileId)
      .map((row) => this.infoFor(profileId, row, inst))
      .filter((i): i is ExtensionInfo => i !== null)
  }

  private infoFor(profileId: string, row: ReturnType<ExtensionsRepo['get']> & object, inst: Instance | undefined): ExtensionInfo | null {
    const dir = this.installDir(profileId, row.extensionId)
    const manifest = dir ? readManifest(dir) : null
    if (!dir || !manifest) return null
    const messages = readMessages(dir, manifest)
    const blockedReason = blockedReasonFor(manifest)
    const loaded = inst?.session.extensions.getExtension(row.extensionId)
    const iconRel = pickIconPath(manifest.icons, 48) ?? pickIconPath(actionOf(manifest)?.default_icon, 48)
    const info: ExtensionInfo = {
      id: row.extensionId,
      name: resolveMessage(String(manifest.name ?? row.extensionId), messages),
      version: String(manifest.version ?? ''),
      icon: iconRel ? this.iconData(dir, iconRel) : null,
      profileId,
      enabled: row.enabled,
      pinned: row.pinned,
      allowPrivate: row.allowPrivate,
      spaces: row.spaces === 'all' ? 'all' : row.spaces.filter((id) => !!this.deps.core.model.getSpace(id)),
      pinnedSpaceIds: row.pinnedSpaceIds.filter((id) => !!this.deps.core.model.getSpace(id)),
      permissions: describePermissions(manifest, { computer: process.platform === 'darwin' ? 'this Mac' : 'this computer' }),
      action: loaded && inst ? this.actionState(inst, loaded) : actionOf(manifest) ? staticAction(manifest, messages) : null,
    }
    if (blockedReason) info.blockedReason = blockedReason
    if (row.allowPrivate) info.privateNote = PRIVATE_UNSUPPORTED_MESSAGE
    if (row.spaces !== 'all') info.spacesNote = PER_SPACE_UNSUPPORTED_MESSAGE
    return info
  }

  private actionState(inst: Instance, ext: Electron.Extension): ExtensionAction | null {
    const { api, ctx } = internals(inst.ext)
    const a = api.browserAction.actionMap.get(ext.id)
    if (!a) return null
    const tabId = ctx.store.getActiveTabOfCurrentWindow()?.id
    const t = tabId !== undefined ? a.tabs[tabId] : undefined
    const details = t?.icon ?? a.icon
    return {
      title: t?.title ?? a.title ?? ext.name,
      icon: this.actionIcon(ext, details),
      badgeText: t?.text ?? a.text ?? '',
      badgeColor: normalizeBadgeColor(t?.color ?? a.color),
      hasPopup: !!api.browserAction.getPopupUrl(ext.id, tabId ?? -1),
    }
  }

  private actionIcon(ext: Electron.Extension, d: IconDetails | undefined): string | null {
    if (!d) return null
    if (typeof d.imageData === 'string') return d.imageData
    if (d.imageData) return pickIconPath(d.imageData, 32)
    const rel = pickIconPath(d.path, 32)
    return rel ? this.iconData(ext.path, rel) : null
  }

  private iconData(root: string, rel: string): string | null {
    const abs = resolve(root, rel.replace(/^\/+/, ''))
    if (!abs.startsWith(resolve(root) + sep)) return null // never read outside the extension folder
    if (this.iconCache.has(abs)) return this.iconCache.get(abs)!
    let out: string | null = null
    try {
      const mime = MIME[extname(abs).toLowerCase()]
      if (mime && statSync(abs).size < 512_000) out = `data:${mime};base64,${readFileSync(abs).toString('base64')}`
    } catch {
      /* missing icon */
    }
    this.iconCache.set(abs, out)
    return out
  }

  async installPreview(input: string, profileId: string): Promise<{ ok: true; preview: InstallPreview } | { ok: false; error: string }> {
    const id = parseWebStoreInput(input)
    if (!id) return { ok: false, error: "That doesn't look like a Chrome Web Store link or extension ID." }
    if (!profileRegistry().get(profileId)) return { ok: false, error: 'Unknown profile' }
    try {
      const staged = await this.stage(id, profileId)
      const m = staged.manifest
      const messages = readMessages(staged.path, m)
      const iconRel = pickIconPath(m.icons, 48)
      const preview: InstallPreview = {
        id,
        name: resolveMessage(String(m.name ?? id), messages),
        version: String(m.version ?? ''),
        icon: iconRel ? this.iconData(staged.path, iconRel) : null,
        permissions: describePermissions(m, { computer: process.platform === 'darwin' ? 'this Mac' : 'this computer' }),
      }
      const blocked = blockedReasonFor(m)
      if (blocked) {
        preview.blockedReason = blocked
        this.discardStaged(profileId, id)
      }
      return { ok: true, preview }
    } catch (e) {
      return { ok: false, error: `Could not download this extension. ${errText(e)}` }
    }
  }

  private async stage(id: string, profileId: string): Promise<{ path: string; manifest: ManifestLike }> {
    const key = `${profileId}\0${id}`
    const prior = this.staged.get(key)
    if (prior && existsSync(prior.path)) return prior
    this.discardStaged(profileId, id)
    const stagingRoot = join(this.stagingDir(), randomUUID())
    mkdirSync(stagingRoot, { recursive: true })
    try {
      const path = await withRetry(async () => {
        rmSync(stagingRoot, { recursive: true, force: true })
        mkdirSync(stagingRoot, { recursive: true })
        return this.source(id, stagingRoot)
      }, EXTENSION_DOWNLOAD_RETRIES)
      const manifest = readManifest(path)
      if (!manifest) throw new Error('The download had no manifest')
      const timer = setTimeout(() => this.discardStaged(profileId, id), 10 * 60_000)
      timer.unref()
      const entry = { path, stagingRoot, manifest, timer }
      this.staged.set(key, entry)
      return entry
    } catch (e) {
      rmSync(stagingRoot, { recursive: true, force: true })
      throw e
    }
  }

  private discardStaged(profileId: string, id: string): void {
    const key = `${profileId}\0${id}`
    const s = this.staged.get(key)
    if (!s) return
    clearTimeout(s.timer)
    this.staged.delete(key)
    rmSync(s.stagingRoot, { recursive: true, force: true })
  }

  async install(id: string, profileId: string): Promise<{ ok: boolean; error?: string }> {
    if (!/^[a-p]{32}$/.test(id)) return { ok: false, error: 'Invalid extension id' }
    if (!profileRegistry().get(profileId)) return { ok: false, error: 'Unknown profile' }
    let staged: { path: string; manifest: ManifestLike }
    try {
      staged = await this.stage(id, profileId)
    } catch (e) {
      return { ok: false, error: `Could not download this extension. ${errText(e)}` }
    }
    const blocked = blockedReasonFor(staged.manifest)
    if (blocked) {
      this.discardStaged(profileId, id)
      return { ok: false, error: blocked }
    }
    const inst = await this.ensureInstance(profileId)
    if (!inst) return { ok: false, error: 'Extensions are not available for this profile' }
    const base = join(this.profileDir(profileId), id)
    const target = join(base, `${staged.manifest.version}_0`)
    try {
      const wasLoaded = inst.session.extensions.getExtension(id)
      if (wasLoaded) inst.session.extensions.removeExtension(id)
      mkdirSync(base, { recursive: true })
      rmSync(target, { recursive: true, force: true })
      renameSync(staged.path, target)
      const s = this.staged.get(`${profileId}\0${id}`)
      if (s) {
        clearTimeout(s.timer)
        this.staged.delete(`${profileId}\0${id}`)
        rmSync(s.stagingRoot, { recursive: true, force: true })
      }
      this.deps.repo.add(profileId, id, this.now())
      this.deps.repo.setEnabled(profileId, id, true)
      await this.loadInto(inst, target)
    } catch (e) {
      this.deps.repo.remove(profileId, id)
      rmSync(base, { recursive: true, force: true })
      return { ok: false, error: `Could not install this extension. ${errText(e)}` }
    }
    for (const w of this.deps.windows()) this.syncTabs(w)
    this.schedulePush(profileId)
    return { ok: true }
  }

  async uninstall(id: string, profileId: string): Promise<void> {
    const inst = this.instances.get(profileId)
    if (inst?.session.extensions.getExtension(id)) inst.session.extensions.removeExtension(id)
    this.deps.repo.remove(profileId, id)
    rmSync(join(this.profileDir(profileId), id), { recursive: true, force: true })
    this.schedulePush(profileId)
  }

  setEnabled(id: string, profileId: string, enabled: boolean): void {
    const row = this.deps.repo.get(profileId, id)
    if (!row) return
    this.deps.repo.setEnabled(profileId, id, enabled)
    const inst = this.instances.get(profileId)
    if (inst) {
      const dir = this.installDir(profileId, id)
      if (!enabled && inst.session.extensions.getExtension(id)) inst.session.extensions.removeExtension(id)
      else if (enabled && dir && !inst.session.extensions.getExtension(id)) {
        void this.loadInto(inst, dir).then(() => this.schedulePush(profileId)).catch((e) => console.error('[extensions] enable failed', e))
      }
    }
    this.schedulePush(profileId)
  }

  setPinned(id: string, profileId: string, pinned: boolean): { ok: boolean; error?: string } {
    const row = this.deps.repo.get(profileId, id)
    if (!row) return { ok: false, error: 'Extension not found' }
    if (pinned && !row.pinned && this.deps.repo.pinnedCount(profileId) >= MAX_PINNED_EXTENSIONS)
      return { ok: false, error: `You can pin up to ${MAX_PINNED_EXTENSIONS} extensions. Unpin one first.` }
    this.deps.repo.setPinned(profileId, id, pinned)
    this.schedulePush(profileId)
    return { ok: true }
  }

  /** Remembered only: Electron cannot load extensions into private sessions, so this has no runtime effect (see privateNote). */
  setAllowPrivate(id: string, profileId: string, allow: boolean): void {
    if (!this.deps.repo.get(profileId, id)) return
    this.deps.repo.setAllowPrivate(profileId, id, allow)
    this.schedulePush(profileId)
  }

  /**
   * Per-Space availability is NOT enforceable: every Space of a profile shares one Electron session, so
   * one extensions instance, one set of content scripts (injected by the engine by URL match, with no
   * per-tab off switch), one background page. Gating only the popup or webRequest would leave content
   * scripts running while claiming the extension is off. So the choice is stored (and shown with a
   * note) and the caller is told plainly that it has no effect. 'all' is the real behaviour.
   */
  setSpaces(id: string, profileId: string, spaces: 'all' | string[]): { ok: boolean; error?: string } {
    if (!this.deps.repo.get(profileId, id)) return { ok: false, error: 'Extension not found' }
    const ids = spaces === 'all' ? 'all' : [...new Set(spaces)].filter((s) => !!this.deps.core.model.getSpace(s))
    this.deps.repo.setSpaces(profileId, id, ids)
    this.schedulePush(profileId)
    return ids === 'all' ? { ok: true } : { ok: false, error: PER_SPACE_UNSUPPORTED_MESSAGE }
  }

  pinToSpace(id: string, profileId: string, spaceId: string, pinned: boolean): void {
    const row = this.deps.repo.get(profileId, id)
    if (!row) throw new Error('Extension not found')
    if (!this.deps.core.model.getSpace(spaceId)) throw new Error('Space not found')
    const live = row.pinnedSpaceIds.filter((s) => !!this.deps.core.model.getSpace(s))
    const has = live.includes(spaceId)
    if (pinned === has) return
    if (pinned) {
      const inSpace = this.deps.repo.list(profileId).filter((r) => r.extensionId !== id && r.pinnedSpaceIds.includes(spaceId)).length
      if (inSpace >= MAX_PINNED_EXTENSIONS) throw new Error(`A Space can show up to ${MAX_PINNED_EXTENSIONS} extensions. Unpin one first.`)
    }
    this.deps.repo.setPinnedSpaces(profileId, id, pinned ? [...live, spaceId] : live.filter((s) => s !== spaceId))
    this.schedulePush(profileId)
  }

  async checkUpdates(): Promise<{ updated: number }> {
    let updated = 0
    for (const inst of this.instances.values()) {
      const before = new Map(inst.session.extensions.getAllExtensions().map((e) => [e.id, e.version]))
      if (before.size === 0) continue
      try {
        await updateExtensions(inst.session)
      } catch (e) {
        console.error('[extensions] update check failed', e)
      }
      for (const e of inst.session.extensions.getAllExtensions()) {
        if (before.get(e.id) !== e.version) updated++
        // An update may add chrome.proxy: pull it out again and leave it listed as blocked.
        if (blockedReasonFor(e.manifest as ManifestLike)) inst.session.extensions.removeExtension(e.id)
      }
      this.schedulePush(inst.profile.id)
    }
    return { updated }
  }

  async activate(windowId: number, id: string, anchor: Rect): Promise<void> {
    const w = [...this.deps.windows()].find((x) => x.win.id === windowId)
    const lt = w?.activeLive()
    if (!w || !lt || lt.internal || lt.wc.isDestroyed()) return
    const inst = this.bySession.get(lt.wc.session)
    if (!inst) return
    await this.activateOn(inst, id, lt.wc, anchor)
  }

  private async activateOn(inst: Instance, id: string, tab: WebContents | undefined, anchor: Rect): Promise<void> {
    if (!tab || tab.isDestroyed() || !inst.session.extensions.getExtension(id)) return
    const { api, ctx } = internals(inst.ext)
    const win = ctx.store.tabToWindow.get(tab)
    if (!win) return
    const url = api.browserAction.getPopupUrl(id, tab.id)
    if (url) await openExtensionPopup({ windowId: win.id, extensionId: id, url, session: inst.session, anchor })
    else ctx.router.sendEvent(id, 'browserAction.onClicked', api.tabs.getTabDetails(tab))
  }

  respondPermission(requestId: string, allow: boolean): void {
    respondExtensionPermission(requestId, allow)
  }

  // ── push ────────────────────────────────────────────────────────────────────

  private schedulePush(profileId: string): void {
    if (this.pushTimers.has(profileId)) return
    const t = setTimeout(() => {
      this.pushTimers.delete(profileId)
      const payload = { profileId, extensions: this.list(profileId) }
      for (const w of this.deps.windows()) w.pushExtensions(payload)
    }, EXTENSIONS_PUSH_MS)
    t.unref()
    this.pushTimers.set(profileId, t)
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function readManifest(dir: string): (ManifestLike & { manifest_version?: number }) | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as ManifestLike
  } catch {
    return null
  }
}

function readMessages(dir: string, m: ManifestLike): Record<string, { message?: string }> | null {
  const lang = typeof m.default_locale === 'string' ? m.default_locale : null
  if (!lang) return null
  try {
    return JSON.parse(readFileSync(join(dir, '_locales', lang, 'messages.json'), 'utf8')) as Record<string, { message?: string }>
  } catch {
    return null
  }
}

function actionOf(m: ManifestLike): { default_title?: string; default_popup?: string; default_icon?: unknown } | null {
  const a = m.action ?? m.browser_action
  return a && typeof a === 'object' ? (a as never) : null
}

function staticAction(m: ManifestLike, messages: Record<string, { message?: string }> | null): ExtensionAction {
  const a = actionOf(m)!
  return {
    title: resolveMessage(a.default_title ?? String(m.name ?? ''), messages),
    icon: null,
    badgeText: '',
    badgeColor: null,
    hasPopup: !!a.default_popup,
  }
}
