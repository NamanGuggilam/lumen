/** Pure policy for the extensions service: where extensions may load, what is refused, retry and version helpers. No Electron. */
import { PROXY_BLOCKED_MESSAGE } from '../../shared/extensions'
import { hasProxyPermission, type ManifestLike } from '../../shared/extensionPermissions'

export const MV2_BLOCKED_MESSAGE = "This extension uses an older format (Manifest V2) that Lumen doesn't support."

/**
 * The only partitions an extension may ever load into: a persistent partition owned by a profile.
 * Never the default session (no partition), Lumen's own UI, or a private (non-persist:) Space.
 */
export function canLoadInto(partition: string | null | undefined, profilePartitions: readonly string[], internalPartition: string): boolean {
  if (!partition || !partition.startsWith('persist:')) return false
  if (partition === internalPartition) return false
  return profilePartitions.includes(partition)
}

/**
 * TEST ONLY: lets fixture extensions use Manifest V2 so the webRequest blocking/ordering machinery can be
 * exercised end to end. Real installs always refuse MV2 (Chrome dropped it; the Web Store no longer serves it).
 */
let allowMv2ForTests = false
export function setAllowManifestV2ForTests(on: boolean): void {
  allowMv2ForTests = on && !!process.env.LUMEN_TEST
}

/** Why Lumen refuses to run this extension, or undefined when it may run. */
export function blockedReasonFor(m: ManifestLike): string | undefined {
  if (hasProxyPermission(m)) return PROXY_BLOCKED_MESSAGE
  if (m.manifest_version !== 3 && !allowMv2ForTests) return MV2_BLOCKED_MESSAGE
  return undefined
}

/** Run `fn`; on failure run it again up to `retries` more times (dropped downloads). */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, retries: number): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(attempt)
    } catch (e) {
      last = e
    }
  }
  throw last
}

/** Directory-safe name for a profile id (ids can be partitions like "persist:space-x"). */
export function profileDirName(profileId: string): string {
  return profileId.replace(/[^a-zA-Z0-9_-]/g, '_')
}

const versionParts = (dir: string): number[] => dir.split('_')[0]!.split('.').map((n) => Number.parseInt(n, 10) || 0)

/** Newest of `1.2.3_0`-style version directory names. */
export function newestVersionDir(names: readonly string[]): string | null {
  let best: string | null = null
  for (const n of names) {
    if (best === null) {
      best = n
      continue
    }
    const a = versionParts(n)
    const b = versionParts(best)
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] ?? 0) - (b[i] ?? 0)
      if (d !== 0) {
        if (d > 0) best = n
        break
      }
    }
  }
  return best
}
