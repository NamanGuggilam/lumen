/**
 * Lumen UI IPC (browserAPI channels) is for Lumen's own renderers only. Anything running in a web/profile
 * session, or at a chrome-extension:// URL, is refused before payload validation.
 */
export interface SenderFacts {
  /** The sender WebContents' session is a web/profile session (tabs, panels, Peek, extensions). */
  inWebSession: boolean
  /** sender.getURL() */
  url: string
  /** The asking frame's URL, when known. */
  frameUrl?: string
}

export function isUntrustedUiSender(f: SenderFacts): boolean {
  if (f.inWebSession) return true
  return /^chrome-extension:/i.test(f.url) || /^chrome-extension:/i.test(f.frameUrl ?? '')
}
