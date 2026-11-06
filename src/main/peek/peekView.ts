import { join } from 'node:path'
import { WebContentsView } from 'electron'
import type { Rect } from '../../shared/ipc'
import { isPeekableUrl } from './triggers'
import type { PeekAnim, PeekView, PeekViewEvents, PeekViewFactory } from './peekHost'

/**
 * Real Peek view: sandboxed, the opener's Space partition, only the media preload (same as tabs).
 * Links inside Peek navigate within Peek; popups load in place.
 */
export function createPeekViewFactory(attachInput: (wc: Electron.WebContents) => void): PeekViewFactory {
  return (url: string, partition: string, events: PeekViewEvents): PeekView => {
    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        preload: join(__dirname, '../preload/media.js'),
      },
    })
    view.setBackgroundColor('#ffffff')
    const wc = view.webContents
    attachInput(wc)

    const onTitle = (_e: unknown, title: string) => events.onTitle(title)
    const onFavicon = (_e: unknown, favicons: string[]) => {
      if (favicons[0]) events.onFavicon(favicons[0])
    }
    const onNav = (_e: unknown, u: string) => events.onUrl(u)
    wc.on('page-title-updated', onTitle)
    wc.on('page-favicon-updated', onFavicon)
    wc.on('did-navigate', onNav)
    wc.on('did-navigate-in-page', onNav)
    wc.setWindowOpenHandler(({ url: target }) => {
      if (isPeekableUrl(target)) void wc.loadURL(target).catch(() => {})
      return { action: 'deny' }
    })
    void wc.loadURL(url).catch(() => {})

    return {
      view,
      wc,
      setBounds: (rect: Rect, animate?: PeekAnim) => (animate ? view.setBounds(rect, { animate }) : view.setBounds(rect)),
      setBorderRadius: (r: number) => view.setBorderRadius(r),
      setVisible: (v: boolean) => view.setVisible(v),
      release: () => {
        if (wc.isDestroyed()) return
        wc.off('page-title-updated', onTitle)
        wc.off('page-favicon-updated', onFavicon)
        wc.off('did-navigate', onNav)
        wc.off('did-navigate-in-page', onNav)
      },
      destroy: () => {
        if (!wc.isDestroyed()) wc.close()
      },
    }
  }
}
