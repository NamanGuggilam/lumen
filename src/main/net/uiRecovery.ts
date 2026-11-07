import type { WebContents } from 'electron'
import { RecoveryLimiter } from './rateLimit'

const MAX_RELOADS = 3
const WINDOW_MS = 30_000
const DELAY_MS = 150

/**
 * Our own UI views (chrome, overlay, panel frame) must never stay dead:
 * when their renderer dies, reload them. Rate-limited so a crash loop can't spin; never throws.
 */
export function recoverOnCrash(wc: WebContents, label: string, reload: () => void = () => wc.reload()): void {
  const limiter = new RecoveryLimiter(MAX_RELOADS, WINDOW_MS)
  wc.on('render-process-gone', (_e, details) => {
    try {
      console.error(`[crash] ${label} renderer gone: ${details.reason}`)
      if (details.reason === 'clean-exit') return
      if (!limiter.tryAcquire()) {
        console.error(`[crash] ${label} keeps crashing; not reloading again`)
        return
      }
      setTimeout(() => {
        try {
          if (!wc.isDestroyed()) reload()
        } catch (err) {
          console.error(`[crash] ${label} reload failed`, err)
        }
      }, DELAY_MS)
    } catch (err) {
      console.error(`[crash] ${label} handler failed`, err)
    }
  })
}

/** Child processes (GPU, utility, …): log, and repaint every view if the GPU process died. Never throws. */
export function handleChildProcessGone(
  details: { type: string; reason: string; name?: string; exitCode?: number },
  repaint: () => void,
): void {
  try {
    console.error(`[crash] child process ${details.type}${details.name ? ` (${details.name})` : ''} gone: ${details.reason} exit=${details.exitCode ?? '?'}`)
    if (details.type === 'GPU' && details.reason !== 'clean-exit') {
      // Chromium restarts the GPU process by itself; give it a moment, then force fresh frames.
      setTimeout(() => {
        try {
          repaint()
        } catch (err) {
          console.error('[crash] repaint failed', err)
        }
      }, DELAY_MS)
    }
  } catch (err) {
    console.error('[crash] child-process-gone handler failed', err)
  }
}
