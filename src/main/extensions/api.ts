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
  /**
   * Per-Space use. 'all' always works. A list of specific Spaces is remembered but cannot be enforced
   * (one session per profile), so it returns { ok: false, error } (see PER_SPACE_UNSUPPORTED_MESSAGE).
   */
  setSpaces(id: string, profileId: string, spaces: 'all' | string[]): { ok: boolean; error?: string }
  /** Show / hide this extension's icon in one Space's header row. Throws a plain-language Error when the Space already shows the maximum. */
  pinToSpace(id: string, profileId: string, spaceId: string, pinned: boolean): void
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
