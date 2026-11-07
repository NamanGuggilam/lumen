import { randomUUID } from 'node:crypto'
import type { ExtensionPermissionPrompt } from '../../shared/extensions'
import { describePermissionRequest as describePermissions } from '../../shared/extensionPermissions'
import { PERMISSION_PROMPT_TIMEOUT_MS } from '../../shared/extensionCompat'

/**
 * chrome.permissions.request -> a prompt in the active window's overlay ('extensions:permissionPrompt').
 * Never grants silently: no sink, a timeout, a second prompt superseding the first, or a closed window all deny.
 */
type Sink = (prompt: ExtensionPermissionPrompt | null) => boolean | void

interface Pending {
  resolve: (allow: boolean) => void
  timer: NodeJS.Timeout
}
const pending = new Map<string, Pending>()
let sink: Sink | null = null
let timeoutMs = PERMISSION_PROMPT_TIMEOUT_MS

/** Wire the UI: send the prompt (or null to dismiss) to the active window's overlay. Return false if nobody could show it. */
export function setPermissionPromptSink(s: Sink | null): void {
  sink = s
}
/** Test seam. */
export function setPermissionPromptTimeout(ms: number): void {
  timeoutMs = ms
}

function icon(ext: Electron.Extension): string | null {
  void ext
  return null
}

export function requestRuntimePermission(extension: Electron.Extension, request: { permissions?: string[]; origins?: string[] }): Promise<boolean> {
  const lines = describePermissions(request)
  if (!sink || lines.length === 0) return Promise.resolve(false)
  const requestId = randomUUID()
  const prompt: ExtensionPermissionPrompt = {
    requestId,
    extension: { id: extension.id, name: String((extension.manifest as { name?: string })?.name ?? extension.name ?? extension.id), icon: icon(extension) },
    permissions: lines,
    kind: 'runtime',
  }
  return new Promise<boolean>((resolve) => {
    const finish = (allow: boolean) => {
      const p = pending.get(requestId)
      if (!p) return
      clearTimeout(p.timer)
      pending.delete(requestId)
      try {
        sink?.(null)
      } catch {
        /* window gone */
      }
      p.resolve(allow)
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    timer.unref?.()
    pending.set(requestId, { resolve, timer })
    let shown: boolean | void = false
    try {
      shown = sink!(prompt)
    } catch {
      shown = false
    }
    if (shown === false) finish(false)
  })
}

/** The UI's answer (IPC 'extensions:respondPermission'). Unknown or repeated ids are ignored. */
export function respondExtensionPermission(requestId: string, allow: boolean): void {
  const p = pending.get(requestId)
  if (!p) return
  clearTimeout(p.timer)
  pending.delete(requestId)
  try {
    sink?.(null)
  } catch {
    /* window gone */
  }
  p.resolve(allow === true)
}

/** Deny everything outstanding (window closed, profile removed). */
export function denyAllPermissionRequests(): void {
  for (const id of [...pending.keys()]) respondExtensionPermission(id, false)
}
