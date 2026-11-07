import { session, type Session } from 'electron'
import { configureSessionUserAgent, installRequestHeaders, type UaPolicy } from './compat/googleSignIn'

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

/** Per-session hooks installed once per partition (ad blocker, downloads). Set at startup. */
let sessionHooks: ((s: Session, partition: string) => void) | null = null
export function setSessionHooks(fn: (s: Session, partition: string) => void): void {
  sessionHooks = fn
}

/**
 * Permissions granted without asking (Chrome does the same for these).
 * Everything else is denied until Phase 6 adds styled prompts. Never a silent grant
 * of camera/mic/location/notifications.
 */
const AUTO_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'])

/** Per-Space (or private) session with Lumen's policies applied exactly once. */
export function getSession(partition: string): Session {
  const s = session.fromPartition(partition)
  if (configured.has(s)) return s
  configured.add(s)

  if (uaPolicy) configureSessionUserAgent(s, uaPolicy)
  sessionHooks?.(s, partition)
  s.setPermissionRequestHandler((_wc, permission, callback) => callback(AUTO_ALLOW.has(permission)))
  s.setPermissionCheckHandler((_wc, permission) => AUTO_ALLOW.has(permission))
  return s
}
