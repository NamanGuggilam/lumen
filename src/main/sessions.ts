import { desktopCapturer, session, systemPreferences, webContents, type Session, type WebContents } from 'electron'
import { AUTO_ALLOW, originOf } from '../shared/permissions'
import { systemAcceptLanguages } from './compat/languages'
import type { PermissionManager } from './privacy/permissionManager'
import { configureSessionUserAgent, installRequestHeaders, type UaPolicy } from './compat/requestHeaders'

/** Every configured session (they live for the app's lifetime). */
const configured = new Set<Session>()

let uaPolicy: UaPolicy | null = null
/** Set once at startup (before any session is created): clean Chrome UA + Google sign-in compat. */
export function setUaPolicy(p: UaPolicy): void {
  uaPolicy = p
}
export function getUaPolicy(): UaPolicy | null {
  return uaPolicy
}

/** Re-install the request-header listener on every session (after privacy.doNotTrack changes). */
export function refreshRequestHeaders(): void {
  if (!uaPolicy) return
  for (const s of configured) installRequestHeaders(s, uaPolicy)
}

/** A web-content session (Space, private Space, panels): not Lumen's own UI (default / internal partitions). */
export function isWebSession(s: Session): boolean {
  return configured.has(s)
}

/** Per-session hooks installed once per partition (ad blocker, downloads). Set at startup. */
let sessionHooks: ((s: Session, partition: string) => void) | null = null
export function setSessionHooks(fn: (s: Session, partition: string) => void): void {
  sessionHooks = fn
}

const partitionOf = new WeakMap<Session, string>()
let permissions: PermissionManager | null = null
/** Set once at startup. Until then (and for anything unprompted) every request is denied. */
export function setPermissionManager(m: PermissionManager): void {
  permissions = m
}

/** Per-Space (or private) session with Lumen's policies applied exactly once. */
export function getSession(partition: string): Session {
  const s = session.fromPartition(partition)
  if (configured.has(s)) return s
  configured.add(s)
  partitionOf.set(s, partition)

  if (uaPolicy) configureSessionUserAgent(s, uaPolicy, partition)
  // Session-level Accept-Language (covers workers and anything the per-tab CDP override doesn't).
  s.setUserAgent(s.getUserAgent(), systemAcceptLanguages())
  sessionHooks?.(s, partition)
  s.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (AUTO_ALLOW.has(permission)) return callback(true)
    if (!permissions) return callback(false)
    const d = details as { requestingUrl?: string; mediaTypes?: ('video' | 'audio')[] }
    permissions.request({ partition, wc, permission, requestingUrl: d.requestingUrl ?? '', mediaTypes: d.mediaTypes }, (granted) => {
      if (!granted || permission !== 'media') return callback(granted)
      // The site is allowed: make sure macOS has been asked too, so the first use is not a silent failure.
      void askSystemMedia(d.mediaTypes ?? []).finally(() => callback(true))
    })
  })
  s.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (AUTO_ALLOW.has(permission)) return true
    if (!permissions) return false
    const origin = originOf(details.embeddingOrigin ?? requestingOrigin)
    return permissions.check(partition, permission, origin, details.mediaType)
  })
  s.setDisplayMediaRequestHandler((request, callback) => {
    const wc = request.frame ? webContents.fromFrame(request.frame) : undefined
    if (!permissions || !wc) return callback(null)
    void permissions.displayMedia(
      {
        partition,
        wc,
        securityOrigin: request.securityOrigin,
        sources: async () =>
          (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 150 } })).map((src) => ({
            id: src.id,
            name: src.name,
            kind: src.id.startsWith('screen:') ? ('screen' as const) : ('window' as const),
            thumbnail: src.thumbnail.toDataURL(),
            native: src,
          })),
      },
      (src) => callback(src ? { video: src as Electron.DesktopCapturerSource } : null),
    )
  })
  return s
}

/** Show the camera and microphone card for a page the user picked from a menu. False when there is nothing to ask. */
export function askSiteMedia(wc: WebContents): boolean {
  const partition = partitionOf.get(wc.session)
  if (!permissions || !partition) return false
  return permissions.askSite(partition, wc, ['camera', 'microphone'])
}

/** macOS keeps its own camera/microphone switch per app: ask once (a no-op when already answered, and off macOS). */
async function askSystemMedia(types: readonly string[]): Promise<void> {
  if (process.platform !== 'darwin' || process.env.LUMEN_TEST) return // tests never raise a system dialog
  for (const [type, kind] of [['video', 'camera'], ['audio', 'microphone']] as const) {
    if (!types.includes(type)) continue
    try {
      if (systemPreferences.getMediaAccessStatus(kind) === 'not-determined') await systemPreferences.askForMediaAccess(kind)
    } catch {
      // best-effort: Chromium asks again when the device is opened
    }
  }
}
