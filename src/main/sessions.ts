import { session, type Session } from 'electron'
import { configureSessionUserAgent, type UaPolicy } from './compat/googleSignIn'

const configured = new WeakSet<Session>()

let uaPolicy: UaPolicy | null = null
/** Set once at startup (before any session is created): clean Chrome UA + Google sign-in compat. */
export function setUaPolicy(p: UaPolicy): void {
  uaPolicy = p
}
export function getUaPolicy(): UaPolicy | null {
  return uaPolicy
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
  s.setPermissionRequestHandler((_wc, permission, callback) => callback(AUTO_ALLOW.has(permission)))
  s.setPermissionCheckHandler((_wc, permission) => AUTO_ALLOW.has(permission))
  return s
}
