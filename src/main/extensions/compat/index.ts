import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Session, BaseWindow } from 'electron'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { AUTH_SILENT_TIMEOUT_MS, WEBREQUEST_BUDGET_MS } from '../../../shared/extensionCompat'
import { familiesFromFiles } from '../../../shared/fontNames'
import { setRequestHooks } from '../../privacy/requestHooks'
import { requestRuntimePermission } from '../permissionBroker'
import { launchWebAuthFlow } from './authFlow'
import { checkNativeHost, defaultHostDirs } from './nativeHost'
import { WebRequestBridge, type CrxContext } from './webRequestBridge'

export interface SidePanelRequest {
  extensionId: string
  /** chrome-extension://<id>/<path> to show in the right panel (loaded in the extension's profile session). */
  url: string
  title: string
  tabId?: number
  /** The extension's profile session partition (the panel view must use the same session). */
  partition?: string
}

/** What the core hands us. Everything is optional; missing pieces degrade to "not available". */
export interface CompatContext {
  profileId?: string
  /** Partition string of the session passed to installExtensionCompat (for the side panel view). */
  partition?: string
  /** Show an extension page in Lumen's right panel (chrome.sidePanel.open / action click). */
  openSidePanel?: (req: SidePanelRequest) => void | Promise<void>
  /** Absolute path of out/preload/extensionCompat.js. Default: next to this bundle (out/preload). */
  preloadPath?: string
  /** Test seams. */
  nativeHostDirs?: string[]
  webRequestBudgetMs?: number
  authSilentTimeoutMs?: number
  onAuthWindow?: (win: BaseWindow) => void
}

export interface CompatHandle {
  bridge: WebRequestBridge
  dispose(): void
}

const FONT_DIRS: Record<string, string[]> = {
  darwin: ['/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Library/Fonts', join(homedir(), 'Library/Fonts')],
  linux: ['/usr/share/fonts', '/usr/local/share/fonts', join(homedir(), '.fonts'), join(homedir(), '.local/share/fonts')],
  win32: ['C:\\Windows\\Fonts'],
}
let fontCache: Promise<{ fontId: string; displayName: string }[]> | null = null
async function systemFonts(): Promise<{ fontId: string; displayName: string }[]> {
  fontCache ??= (async () => {
    const files: string[] = []
    const walk = async (dir: string, depth: number): Promise<void> => {
      let ents: import('node:fs').Dirent[]
      try {
        ents = await fs.readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of ents) {
        if (e.isDirectory() && depth < 3) await walk(join(dir, e.name), depth + 1)
        else if (e.isFile()) files.push(e.name)
      }
    }
    for (const d of FONT_DIRS[process.platform] ?? []) await walk(d, 0)
    return familiesFromFiles(files).map((n) => ({ fontId: n, displayName: n }))
  })()
  return fontCache
}

const ok = (value?: unknown) => ({ ok: true, value })
const fail = (e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) })

/**
 * Entry point: the core calls this right after creating a profile's ElectronChromeExtensions (before any extension
 * loads). Needs the library instance, the profile's session, and optionally a CompatContext.
 */
export function installExtensionCompat(ext: ElectronChromeExtensions, session: Session, ctx: CompatContext = {}): CompatHandle {
  const crx = (ext as unknown as { ctx: CrxContext; ctx2?: never }).ctx
  const impl = (crx.store as unknown as { impl: { requestPermissions?: unknown } }).impl
  // chrome.permissions.request -> the overlay prompt, unless the core already supplied its own handler.
  impl.requestPermissions ??= requestRuntimePermission

  // 1. webRequest forwarding
  const bridge = new WebRequestBridge(crx, { budgetMs: ctx.webRequestBudgetMs ?? WEBREQUEST_BUDGET_MS })
  setRequestHooks(session, bridge)

  // 2. extra preload around the library's (see src/preload/extensionCompat.ts)
  registerPreloads(session, ctx.preloadPath ?? join(__dirname, '../preload/extensionCompat.js'))

  const h = crx.router.handle.bind(crx.router)
  const manifestOf = (id: string) => (session.extensions ?? (session as never as { getExtension: never })).getExtension(id)?.manifest as Record<string, any> | undefined

  // 3. chrome.identity
  h('identity.launchWebAuthFlow', async (e, details: { url?: unknown; interactive?: unknown }) => {
    try {
      const url = await launchWebAuthFlow(session, e.extension!.id, details, {
        silentTimeoutMs: ctx.authSilentTimeoutMs ?? AUTH_SILENT_TIMEOUT_MS,
        onWindow: ctx.onAuthWindow,
      })
      return ok(url)
    } catch (err) {
      return fail(err)
    }
  }, { permission: 'identity' })

  // 4. native messaging: report a missing / forbidden host
  h('native.check', async (e, application: unknown) => {
    if (typeof application !== 'string') return { ok: false, error: 'Invalid native host name.' }
    return checkNativeHost(application, e.extension!.id, ctx.nativeHostDirs ?? defaultHostDirs())
  }, { permission: 'nativeMessaging' })

  // 5. fontSettings
  h('fontSettings.getFontList', async () => {
    try {
      return ok(await systemFonts())
    } catch (err) {
      return fail(err)
    }
  }, { permission: 'fontSettings' })

  // 6. sidePanel
  const sp = new Map<string, { path?: string; enabled?: boolean }>()
  const behavior = new Map<string, boolean>()
  const panelPath = (id: string, tabId?: number) => {
    const o = sp.get(`${id}:${tabId ?? ''}`) ?? sp.get(`${id}:`)
    if (o?.enabled === false) return null
    return o?.path ?? (manifestOf(id)?.side_panel?.default_path as string | undefined) ?? null
  }
  h('sidePanel.setOptions', (e, o: { tabId?: number; path?: string; enabled?: boolean }) => {
    sp.set(`${e.extension!.id}:${o?.tabId ?? ''}`, { path: typeof o?.path === 'string' ? o.path : undefined, enabled: o?.enabled })
    return ok()
  }, { permission: 'sidePanel' })
  h('sidePanel.getOptions', (e, o: { tabId?: number }) => {
    const id = e.extension!.id
    const cur = sp.get(`${id}:${o?.tabId ?? ''}`) ?? sp.get(`${id}:`) ?? {}
    return ok({ enabled: cur.enabled ?? true, path: cur.path ?? manifestOf(id)?.side_panel?.default_path })
  }, { permission: 'sidePanel' })
  h('sidePanel.setPanelBehavior', (e, b: { openPanelOnActionClick?: boolean }) => {
    behavior.set(e.extension!.id, b?.openPanelOnActionClick === true)
    return ok()
  }, { permission: 'sidePanel' })
  h('sidePanel.getPanelBehavior', (e) => ok({ openPanelOnActionClick: behavior.get(e.extension!.id) === true }), { permission: 'sidePanel' })
  h('sidePanel.open', async (e, o: { tabId?: number; windowId?: number }) => {
    const id = e.extension!.id
    const path = panelPath(id, o?.tabId)
    if (!path) return fail(new Error('No side panel is set for this extension.'))
    if (!ctx.openSidePanel) return fail(new Error('Side panels are not available.'))
    try {
      await ctx.openSidePanel({ extensionId: id, url: `chrome-extension://${id}/${path.replace(/^\//, '')}`, title: String(manifestOf(id)?.name ?? id), tabId: o?.tabId, partition: ctx.partition })
      return ok()
    } catch (err) {
      return fail(err)
    }
  }, { permission: 'sidePanel' })

  return {
    bridge,
    dispose() {
      setRequestHooks(session, null)
      bridge.dispose()
    },
  }
}

/** [mine-pre, library, mine-post] for both frame and worker contexts, so chrome.* is complete before worker code runs. */
function registerPreloads(session: Session, mine: string): void {
  const have = session.getPreloadScripts()
  if (have.some((s) => s.id === 'lumen-ext-pre-frame')) return
  const lib = have.filter((s) => s.id === 'crx-mv2-preload' || s.id === 'crx-mv3-preload')
  for (const s of lib) session.unregisterPreloadScript(s.id)
  for (const type of ['frame', 'service-worker'] as const) {
    session.registerPreloadScript({ id: `lumen-ext-pre-${type}`, type, filePath: mine })
    const l = lib.find((s) => s.type === type)
    if (l) session.registerPreloadScript({ id: l.id, type, filePath: l.filePath })
    session.registerPreloadScript({ id: `lumen-ext-post-${type}`, type, filePath: mine })
  }
}
