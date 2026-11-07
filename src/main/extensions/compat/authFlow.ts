import { BaseWindow, WebContentsView, type Session } from 'electron'

export interface AuthFlowOptions {
  /** Silent (interactive:false) flows give up after this long. */
  silentTimeoutMs: number
  /** Test seam: observe the window (e.g. to close it). */
  onWindow?: (win: BaseWindow) => void
}

/**
 * chrome.identity.launchWebAuthFlow: open the provider's page in a Lumen window (BaseWindow + WebContentsView, in the
 * extension's profile session so existing sign-ins are used), resolve with the first navigation to
 * https://<extension-id>.chromiumapp.org/..., reject if the user closes it or (non-interactive) it needs interaction.
 */
export function launchWebAuthFlow(session: Session, extensionId: string, details: { url?: unknown; interactive?: unknown }, o: AuthFlowOptions): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const raw = typeof details?.url === 'string' ? details.url : ''
    let target: URL
    try {
      target = new URL(raw)
    } catch {
      return reject(new Error('Invalid url.'))
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return reject(new Error('Invalid url.'))
    const interactive = details.interactive === true
    const prefix = `https://${extensionId}.chromiumapp.org/`

    const win = new BaseWindow({ width: 520, height: 720, show: interactive, title: 'Sign in' })
    const view = new WebContentsView({ webPreferences: { session, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    win.contentView.addChildView(view)
    const fit = () => {
      const b = win.getContentBounds()
      view.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
    }
    fit()
    win.on('resize', fit)
    o.onWindow?.(win)
    const wc = view.webContents

    let settled = false
    let timer: NodeJS.Timeout | null = null
    const end = (err: Error | null, url?: string) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (err) reject(err)
      else resolve(url!)
      try {
        if (!wc.isDestroyed()) wc.close()
        if (!win.isDestroyed()) win.close()
      } catch {
        /* already closed */
      }
    }
    const watch = (e: { preventDefault(): void; url?: string }, url?: string) => {
      const u = e.url ?? url ?? ''
      if (u.startsWith(prefix) || u === prefix.slice(0, -1)) {
        e.preventDefault()
        end(null, u)
      }
    }
    wc.on('will-redirect', watch as never)
    wc.on('will-navigate', watch as never)
    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(prefix)) end(null, url)
      else if (/^https?:/i.test(url)) void wc.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    wc.on('did-fail-load', (_e, code, _d, _u, isMain) => {
      if (isMain && code !== -3) end(new Error('Authorization page could not be loaded.'))
    })
    win.on('closed', () => end(new Error('The user did not approve access.')))
    if (!interactive) {
      wc.on('did-finish-load', () => end(new Error('User interaction required.')))
      timer = setTimeout(() => end(new Error('User interaction required.')), o.silentTimeoutMs)
    }
    void wc.loadURL(target.toString()).catch(() => {})
  })
}
