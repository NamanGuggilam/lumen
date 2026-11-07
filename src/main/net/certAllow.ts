/**
 * Session-only certificate exceptions. In memory, never persisted. An exception is exactly
 * (partition scope, host, certificate fingerprint): a different host, a different certificate
 * or another partition is still rejected. Internal (lumen://) and non-https pages never get one.
 */
export class CertAllowList {
  private readonly allowed = new Set<string>()

  private key(scope: string, host: string, fingerprint: string): string {
    return JSON.stringify([scope, host.toLowerCase(), fingerprint])
  }

  /** Returns false (and records nothing) when an exception is not permitted. */
  allow(scope: string, url: string, fingerprint: string): boolean {
    const host = eligibleHost(url)
    if (!host || !fingerprint) return false
    this.allowed.add(this.key(scope, host, fingerprint))
    return true
  }

  isAllowed(scope: string, url: string, fingerprint: string): boolean {
    const host = eligibleHost(url)
    if (!host || !fingerprint) return false
    return this.allowed.has(this.key(scope, host, fingerprint))
  }

  clear(): void {
    this.allowed.clear()
  }
}

/** Host (with port) of an https URL, else null. */
export function eligibleHost(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.host ? u.host : null
  } catch {
    return null
  }
}
