import { WebContentsView } from 'electron'
import { clipReadScript } from '../../shared/clippings'

const CLIP_WORLD = 1009
/** Time for the page to load, then for its own scripts to fill the piece in. */
const LOAD_TIMEOUT_MS = 25_000
const SETTLE_MS = 2_500

/**
 * Load a page out of sight in a Space's session (so its sign-ins apply) and read one piece of it. The view is never
 * attached to a window, is muted, cannot open windows, and is destroyed afterwards. Null: not found or not loaded.
 */
export function readClipInBackground(url: string, partition: string, selector: string): Promise<string | null> {
  return new Promise((resolve) => {
    const view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    const wc = view.webContents
    let finished = false
    const finish = (value: string | null) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (!wc.isDestroyed()) wc.close()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), LOAD_TIMEOUT_MS)
    wc.setAudioMuted(true)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-prevent-unload', (e) => e.preventDefault())
    wc.once('did-stop-loading', () => {
      setTimeout(() => {
        if (wc.isDestroyed()) return finish(null)
        void wc
          .executeJavaScriptInIsolatedWorld(CLIP_WORLD, [{ code: clipReadScript(selector) }])
          .then((v: unknown) => finish(typeof v === 'string' ? v : null))
          .catch(() => finish(null))
      }, SETTLE_MS)
    })
    wc.once('render-process-gone', () => finish(null))
    void wc.loadURL(url).catch(() => {})
  })
}
