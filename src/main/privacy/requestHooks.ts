import type { Session } from 'electron'
import type { BlockingResult } from '../../shared/webRequestMerge'

/**
 * Extension webRequest hooks, one set per session. Lumen keeps the only Electron webRequest listener per event
 * (contentBlocker: onBeforeRequest; requestHeaders: onBeforeSendHeaders + onHeadersReceived) and asks these hooks
 * first. A hook returns null when no extension cares about the request (the fast path: zero cost).
 */
export interface RequestHooks {
  beforeRequest(d: Electron.OnBeforeRequestListenerDetails): Promise<BlockingResult> | null
  beforeSendHeaders(d: Electron.OnBeforeSendHeadersListenerDetails): Promise<BlockingResult> | null
  headersReceived(d: Electron.OnHeadersReceivedListenerDetails): Promise<BlockingResult> | null
}

const hooks = new WeakMap<Session, RequestHooks>()
export function setRequestHooks(s: Session, h: RequestHooks | null): void {
  if (h) hooks.set(s, h)
  else hooks.delete(s)
}
export function getRequestHooks(s: Session): RequestHooks | undefined {
  return hooks.get(s)
}
