import type { Rect } from '../../shared/ipc'
import { Menu, WebContentsView, type BrowserWindow } from 'electron'
import { webContentsTarget } from '../media/webContentsTarget'
import { getSession } from '../sessions'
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
}

/** Real WebContentsView factories for PanelHost. Not unit-tested (needs a window); see tests/e2e/panels.spec.ts. */
/** setBounds that skips identical non-animated targets, so routine re-layouts never cancel a slide. */
function memoBounds(view: { setBounds(r: Rect, o?: Electron.BoundsOptions): void }) {
  let last: Rect | null = null
  return (r: Rect, o?: { animate?: { duration: number; easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' } }) => {
    const same = last && last.x === r.x && last.y === r.y && last.width === r.width && last.height === r.height
    if (same && !o?.animate) return
    last = r
    view.setBounds(r, o)
  }
}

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
      wc.on('page-title-updated', (_e, title) => cb.onTitle(title))
      wc.on('page-favicon-updated', (_e, icons) => {
        if (icons[0]) cb.onFavicon(icons[0])
      })
      // Sign-in popups and target=_blank links stay inside the panel.
      wc.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) void wc.loadURL(url).catch(() => {})
        return { action: 'deny' }
      })
      return {
        view,
        webContentsId: wc.id,
        setBounds: memoBounds(view),
        setVisible: (v) => view.setVisible(v),
        setBorderRadius: (r) => view.setBorderRadius(r),
        loadURL: (url) => void wc.loadURL(url).catch(() => {}),
        reload: (hard) => (hard ? wc.reloadIgnoringCache() : wc.reload()),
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
      return {
        view,
        webContentsId: view.webContents.id,
        setBounds: memoBounds(view),
        setVisible: (v) => view.setVisible(v),
        setBorderRadius: (r) => view.setBorderRadius(r),
        send: (state: PanelUiState) => {
          if (!view.webContents.isDestroyed()) view.webContents.send('panel:state', state)
        },
        popupMenu: (items: PanelMenuItem[]) => {
          const menu = Menu.buildFromTemplate(
            items.map((i) =>
              i.separator
                ? { type: 'separator' as const }
                : { label: i.label, enabled: i.enabled ?? true, click: () => i.run?.() },
            ),
          )
          menu.popup({ window: d.getWindow() ?? undefined })
        },
      }
    },
  }
}
