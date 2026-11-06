export interface SitePermission {
  origin: string
  permission: string
  decision: 'allow' | 'deny'
}

/** Remembered per-site permission decisions. Phase 6 (styled prompts) fills this; until then every non-auto-allowed request is denied and nothing is stored. */
export function listPermissions(): SitePermission[] {
  return []
}
