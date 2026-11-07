/** Tiny seam so browserWindow.ts can tell the extensions service that a window's views changed. */
import type { BrowserWindowController } from '../browserWindow'

let handler: ((w: BrowserWindowController) => void) | null = null
export function setTabSyncHandler(h: ((w: BrowserWindowController) => void) | null): void {
  handler = h
}
export function notifyTabsSynced(w: BrowserWindowController): void {
  try {
    handler?.(w)
  } catch (e) {
    console.error('[extensions] tab sync failed', e)
  }
}
