/**
 * Extensions service as seen by IPC. CONTRACT for Phase 7 agents: the extensions core implements it and
 * calls setExtensionsApi() at startup; until then every call reports "not available".
 */
import type { ExtensionInfo, InstallPreview } from '../../shared/extensions'
import type { Rect } from '../../shared/ipc'

export interface ExtensionsApi {
  list(profileId: string): ExtensionInfo[]
  installPreview(input: string, profileId: string): Promise<{ ok: true; preview: InstallPreview } | { ok: false; error: string }>
  install(id: string, profileId: string): Promise<{ ok: boolean; error?: string }>
  uninstall(id: string, profileId: string): Promise<void>
  setEnabled(id: string, profileId: string, enabled: boolean): void
  setPinned(id: string, profileId: string, pinned: boolean): { ok: boolean; error?: string }
  setAllowPrivate(id: string, profileId: string, allow: boolean): void
  checkUpdates(): Promise<{ updated: number }>
  /** Open the action popup (or fire onClicked) for the active tab of the asking window, anchored at `anchor` (window coords). */
  activate(windowId: number, id: string, anchor: Rect): Promise<void>
  respondPermission(requestId: string, allow: boolean): void
}

let impl: ExtensionsApi | null = null
export function setExtensionsApi(api: ExtensionsApi | null): void {
  impl = api
}
export function extensionsApi(): ExtensionsApi {
  if (!impl) throw new Error('Extensions are not available')
  return impl
}
