import { net, type WebContents } from 'electron'
import { buildLoadError, type LoadErrorInfo } from '../../shared/netError'
import type { TabRuntime } from '../../shared/model'
import { canProceed } from '../net/certGate'

export interface LoadErrorDeps {
  set: (patch: Partial<TabRuntime>) => void
  current: () => LoadErrorInfo | null | undefined
  /** Read live so settings changes apply. */
  network: () => { autoRetryOffline: boolean; offlinePollSeconds: number }
}

/**
 * Main-frame load failures → `runtime.loadError` (the chrome draws the page). Subframes and ABORTED
 * never produce one. The error clears on the next committed navigation. Offline pages quietly retry
 * once the OS reports a connection.
 */
export function wireLoadErrors(wc: WebContents, d: LoadErrorDeps): { dispose: () => void } {
  let navPending = false
  let timer: ReturnType<typeof setInterval> | null = null

  const stopTimer = () => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const syncTimer = () => {
    const cur = d.current()
    const cfg = d.network()
    if (!cur || cur.kind !== 'offline' || !cfg.autoRetryOffline) return stopTimer()
    if (timer) return
    timer = setInterval(() => {
      try {
        const e = d.current()
        if (!e || e.kind !== 'offline' || wc.isDestroyed()) return stopTimer()
        if (net.isOnline()) {
          stopTimer()
          void wc.loadURL(e.url).catch(() => {})
        }
      } catch {
        stopTimer()
      }
    }, Math.max(1, d.network().offlinePollSeconds) * 1000)
  }

  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) navPending = true
  })
  wc.on('did-navigate', () => {
    if (navPending && d.current()) {
      d.set({ loadError: null })
      stopTimer()
    }
  })
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    try {
      const err = buildLoadError(code, url, isMainFrame)
      if (!err) return
      navPending = false
      if (err.kind === 'cert') err.canProceed = canProceed(wc, url)
      d.set({ loadError: err, loading: false, progress: 1 })
      syncTimer()
    } catch (e) {
      console.error('[loadErrors] did-fail-load handler failed', e)
    }
  })
  return { dispose: stopTimer }
}
