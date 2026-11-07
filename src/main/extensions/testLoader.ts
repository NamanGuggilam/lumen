/**
 * TEST-ONLY seam (LUMEN_TEST + LUMEN_EXT_FIXTURES=<dir>): loads every unpacked extension under <dir> into each persistent
 * Space session with a minimal ElectronChromeExtensions instance, then calls installExtensionCompat. The extensions core
 * replaces this at merge: delete this file and its two call sites in src/main/index.ts.
 */
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app, type Session } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { setExtensionsApi } from './api'
import { installExtensionCompat, type CompatHandle } from './compat'
import { requestRuntimePermission, respondExtensionPermission } from './permissionBroker'

export interface FixtureSession {
  partition: string
  session: Session
  ext: ElectronChromeExtensions
  compat: CompatHandle
  ready: Promise<void>
  /** CWS-gated e2e only (LUMEN_E2E_CWS=1): install a store extension into this session. */
  installFromStore: (id: string) => Promise<string>
}
type PanelWindow = { showExtensionPanel(url: string, title: string, partition: string): void }
let windowProvider: (() => PanelWindow | null) | null = null
/** index.ts supplies the focused window (for chrome.sidePanel.open). */
export function setFixtureWindowProvider(f: () => PanelWindow | null): void {
  windowProvider = f
}
export const fixtureSessions = new Map<string, FixtureSession>()

export function installTestFixtureExtensions(s: Session, partition: string): void {
  const dir = process.env.LUMEN_EXT_FIXTURES
  if (!process.env.LUMEN_TEST || !dir || !partition.startsWith('persist:space-')) return
  const ext = new ElectronChromeExtensions({ session: s, requestPermissions: requestRuntimePermission })
  const compat = installExtensionCompat(ext, s, {
    partition,
    openSidePanel: (r) => {
      const w = windowProvider?.()
      if (!w) throw new Error('No window')
      w.showExtensionPanel(r.url, r.title, partition)
    },
    nativeHostDirs: process.env.LUMEN_NATIVE_HOST_DIRS ? process.env.LUMEN_NATIVE_HOST_DIRS.split(':') : undefined,
    webRequestBudgetMs: process.env.LUMEN_EXT_WR_BUDGET_MS ? Number(process.env.LUMEN_EXT_WR_BUDGET_MS) : undefined,
  })
  if (process.env.LUMEN_EXT_DEBUG) {
    s.serviceWorkers.on('console-message', (_e, d) => console.log('[sw]', d.message))
    console.log('[preloads]', JSON.stringify(s.getPreloadScripts().map((x) => [x.id, x.type])))
  }
  const ready = (async () => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) await s.extensions.loadExtension(p, { allowFileAccess: true }).catch((e) => console.error('fixture load failed', name, e))
    }
  })()
  const installFromStore = async (id: string): Promise<string> => {
    const { installExtension } = await import('electron-chrome-web-store')
    const e = await installExtension(id, { session: s, extensionsPath: join(app.getPath('userData'), 'cws-extensions') })
    return e.id
  }
  fixtureSessions.set(partition, { partition, session: s, ext, compat, ready, installFromStore })
  // The IPC handler for 'extensions:respondPermission' needs an ExtensionsApi; this stub is all the tests use.
  setExtensionsApi({
    list: () => [],
    installPreview: async () => ({ ok: false, error: 'test' }),
    install: async () => ({ ok: false }),
    uninstall: async () => {},
    setEnabled: () => {},
    setPinned: () => ({ ok: false }),
    setAllowPrivate: () => {},
    checkUpdates: async () => ({ updated: 0 }),
    activate: async () => {},
    respondPermission: respondExtensionPermission,
  })
}

// Test hook: lets e2e specs reach the per-session fixtures (LUMEN_TEST only; this file is only active then).
if (process.env.LUMEN_TEST) (globalThis as Record<string, unknown>).__lumenExt = fixtureSessions
