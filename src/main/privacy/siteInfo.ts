import type { SiteInfo } from '../../shared/ipc'
import { hostMatchesException, normalizeExceptions, normalizeHost } from './hosts'

/** Pure logic for the site-info popover: what to show for a URL, and how the per-site switch edits the exceptions list. */

/** Counts requests the blocker stopped, per webContents. Reset when a tab starts a new page. */
export class PageBlockCounter {
  private counts = new Map<number, number>()
  constructor(private readonly maxEntries = 500) {}

  increment(id: number): void {
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1)
    // Bounded: webContents come and go, ids are never reused, so drop the oldest.
    if (this.counts.size > this.maxEntries) this.counts.delete(this.counts.keys().next().value as number)
  }
  get(id: number): number {
    return this.counts.get(id) ?? 0
  }
  reset(id: number): void {
    this.counts.delete(id)
  }
}

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

export function buildSiteInfo(args: { url: string; blocked: number; adblockEnabled: boolean; exceptions: readonly string[] }): SiteInfo {
  const u = parse(args.url)
  const web = !!u && (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname
  if (!web || !u) return { supported: false, host: '', secure: false, blocked: 0, adblockEnabled: args.adblockEnabled, allowed: false }
  const host = u.hostname.toLowerCase()
  return {
    supported: true,
    host,
    secure: u.protocol === 'https:',
    blocked: args.blocked,
    adblockEnabled: args.adblockEnabled,
    allowed: hostMatchesException(host, normalizeExceptions(args.exceptions)),
  }
}

/**
 * New exceptions list for "block ads on <host>". Allowing adds the host. Blocking removes the host
 * and any parent entry that covers it (a parent entry would keep the site allowed).
 */
export function withBlocking(exceptions: readonly string[], rawHost: string, block: boolean): string[] {
  const host = normalizeHost(rawHost)
  if (!host) return [...exceptions]
  const list = normalizeExceptions(exceptions)
  if (!block) return list.includes(host) ? list : [...list, host]
  return list.filter((e) => !hostMatchesException(host, [e]))
}
