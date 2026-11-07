/**
 * Popup host seam. The extensions UI implements the real host (a Lumen WebContentsView card above the overlay);
 * until then this minimal implementation records the request so callers and tests have a stable target.
 */
import type { Rect } from '../../shared/ipc'

export interface ExtensionPopupRequest {
  windowId: number
  extensionId: string
  url: string
  session: Electron.Session
  anchor: Rect
}

let host: ((req: ExtensionPopupRequest) => void | Promise<void>) | null = null
/** Last request seen by the minimal host (tests read this). */
let last: ExtensionPopupRequest | null = null

/** The UI host registers itself here. */
export function setExtensionPopupHost(h: ((req: ExtensionPopupRequest) => void | Promise<void>) | null): void {
  host = h
}
export function lastPopupRequest(): ExtensionPopupRequest | null {
  return last
}

export async function openExtensionPopup(req: { windowId: number; extensionId: string; url: string; session: Electron.Session; anchor: Rect }): Promise<void> {
  last = req
  await host?.(req)
}
