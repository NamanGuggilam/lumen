import { session, type Session } from 'electron'

const configured = new WeakSet<Session>()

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

  s.setPermissionRequestHandler((_wc, permission, callback) => callback(AUTO_ALLOW.has(permission)))
  s.setPermissionCheckHandler((_wc, permission) => AUTO_ALLOW.has(permission))
  return s
}
