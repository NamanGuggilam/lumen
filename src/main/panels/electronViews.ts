import type { Rect } from '../../shared/ipc'
import { Menu, WebContentsView, type BrowserWindow } from 'electron'
import { webContentsTarget } from '../media/webContentsTarget'
import { getSession } from '../sessions'
import { RecoveryLimiter } from '../net/rateLimit'
import { recoverOnCrash } from '../net/uiRecovery'
import type { FrameHandle, PanelMenuItem, PanelViewCallbacks, PanelViewHandle } from './panelHost'
import type { PanelDef } from '../../shared/model'
import type { PanelUiState } from '../../shared/panels'

export interface ElectronViewDeps {
  /** Partition web panels use (the Personal profile's). */
  partition(): string
  /** Absolute path of the built media preload (out/preload/media.js). */
  mediaPreload: string
  /** Absolute path of the built main preload (out/preload/index.js): gives the frame window.browserAPI. */
  framePreload: string
  /** Loads panel.html into the frame's webContents (dev server URL or file). */
  loadFrame(wc: Electron.WebContents): void
  /** Window used to anchor native context menus. */
  getWindow(): BrowserWindow | null
  /** Every view created (panel pages and the frame): lets the window track the pointer over them. */
  onView?(view: WebContentsView): void
  /** Opt-in diagnostics (LUMEN_EDGE_TRACE): panel page created / crashed / failed to load / hung. */
  trace?(entry: Record<string, unknown>): void
}

/** A failed panel page load is retried this many times a minute, after this delay. */
const LOAD_RETRIES = 3
const LOAD_RETRY_WINDOW_MS = 60_000
const LOAD_RETRY_DELAY_MS = 1500
const ERR_ABORTED = -3

/** Real WebContentsView factories for PanelHost. Not unit-tested (needs a window); see tests/e2e/panels.spec.ts. */
/** setBounds that skips identical non-animated targets, so routine re-layouts never cancel a slide. */
function memoBounds(view: { setBounds(r: Rect, o?: Electron.BoundsOptions): void }) {
  let last: Rect | null = null
  const set = (r: Rect, o?: { animate?: { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' } }) => {
    const same = last && last.x === r.x && last.y === r.y && last.width === r.width && last.height === r.height
    if (same && !o?.animate) return
    last = r
    view.setBounds(r, o)
  }
  /** Apply the last target again, memo or not. */
  const again = () => {
    if (last) view.setBounds(last)
  }
  return { set, again }
}

/** Shared by panel pages and the strip frame: native state, a forced repaint, and "is it producing frames". */
function viewHealth(view: WebContentsView, again: () => void, world?: number) {
  const wc = view.webContents
  const RAF = 'new Promise((r) => requestAnimationFrame(() => r(true)))'
  return {
    probe: () => ({ visible: view.getVisible(), bounds: view.getBounds() }),
    repaint: () => {
      if (wc.isDestroyed()) return
      view.setVisible(false)
      view.setVisible(true)
      again()
      wc.invalidate()
    },
    paints: async (ms: number): Promise<boolean> => {
      if (wc.isDestroyed() || wc.isCrashed()) return false
      if (wc.isLoading()) return true // still loading: no verdict, not a paint failure
      try {
        const run = world === undefined ? wc.executeJavaScript(RAF) : wc.executeJavaScriptInIsolatedWorld(world, [{ code: RAF }])
        return (await Promise.race([run, new Promise<false>((r) => setTimeout(() => r(false), ms))])) === true
      } catch {
        return true // the page refused the script (navigating): no verdict
      }
    },
  }
}

/** Isolated world for the panel page paint probe (never the page's own world). */
const PANEL_PROBE_WORLD = 1005

export function createElectronPanelFactories(d: ElectronViewDeps) {
  return {
    createView(def: PanelDef, cb: PanelViewCallbacks): PanelViewHandle {
      const partition = d.partition()
      const view = new WebContentsView({
        webPreferences: {
          partition: def.partition ?? partition, // Personal's session; an extension side panel uses its own profile's
          preload: d.mediaPreload,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          backgroundThrottling: false, // music keeps playing when the panel is hidden
          autoplayPolicy: 'no-user-gesture-required', // pill play/pause comes from another webContents
          // plugins / EME are left at their defaults: Widevine (castLabs ECS) must stay available
        },
      })
      getSession(def.partition ?? partition) // apply Lumen's permission policy once
      view.setBackgroundColor('#ffffff')
      d.onView?.(view)
      const wc = view.webContents
      const bounds = memoBounds(view)
      wc.on('page-title-updated', (_e, title) => cb.onTitle(title))
      wc.on('page-favicon-updated', (_e, icons) => {
        if (icons[0]) cb.onFavicon(icons[0])
      })
      // A panel page must not stay dead or blank: reload it when its renderer dies, retry a failed load.
      d.trace?.({ ev: 'panel-create', id: def.id })
      // loadURL, not reload(): a renderer that died before its first commit has nothing to reload.
      recoverOnCrash(wc, `panel ${def.id}`, () => void wc.loadURL(wc.getURL() || def.url).catch(() => {}))
      wc.on('render-process-gone', (_e, details) => d.trace?.({ ev: 'panel-crash', id: def.id, reason: details.reason }))
      wc.on('unresponsive', () => d.trace?.({ ev: 'panel-hung', id: def.id }))
      const retries = new RecoveryLimiter(LOAD_RETRIES, LOAD_RETRY_WINDOW_MS)
      wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
        if (!isMainFrame || code === ERR_ABORTED) return
        const retry = retries.tryAcquire()
        d.trace?.({ ev: 'panel-fail-load', id: def.id, code, desc, retry })
        if (!retry) return
        setTimeout(() => {
          if (!wc.isDestroyed()) void wc.loadURL(url || def.url).catch(() => {})
        }, LOAD_RETRY_DELAY_MS)
      })
      // Sign-in popups and target=_blank links stay inside the panel.
      wc.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) void wc.loadURL(url).catch(() => {})
        return { action: 'deny' }
      })
      return {
        view,
        webContentsId: wc.id,
        setBounds: bounds.set,
        ...viewHealth(view, bounds.again, PANEL_PROBE_WORLD),
        setVisible: (v) => view.setVisible(v),
        setBorderRadius: (r) => view.setBorderRadius(r),
        loadURL: (url) => void wc.loadURL(url).catch(() => {}),
        reload: (hard) => (hard ? wc.reloadIgnoringCache() : wc.reload()),
        back: () => {
          if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
        },
        forward: () => {
          if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
        },
        getURL: () => wc.getURL(),
        getTitle: () => wc.getTitle(),
        target: webContentsTarget(wc),
        destroy: () => {
          if (!wc.isDestroyed()) wc.close()
        },
      }
    },

    createFrame(): FrameHandle {
      const view = new WebContentsView({
        webPreferences: { preload: d.framePreload, sandbox: true, contextIsolation: true, nodeIntegration: false },
      })
      view.setBackgroundColor('#00000000')
      d.onView?.(view)
      d.loadFrame(view.webContents)
      const bounds = memoBounds(view)
      return {
        view,
        webContentsId: view.webContents.id,
        setBounds: bounds.set,
        ...viewHealth(view, bounds.again),
        setVisible: (v) => view.setVisible(v),
        setBorderRadius: (r) => view.setBorderRadius(r),
        send: (state: PanelUiState) => {
          if (!view.webContents.isDestroyed()) view.webContents.send('panel:state', state)
        },
        popupMenu: (items: PanelMenuItem[], onClose?: () => void) => {
          const menu = Menu.buildFromTemplate(
            items.map((i) =>
              i.separator
                ? { type: 'separator' as const }
                : { label: i.label, enabled: i.enabled ?? true, click: () => i.run?.() },
            ),
          )
          menu.popup({ window: d.getWindow() ?? undefined, callback: () => onClose?.() })
        },
      }
    },
  }
}
