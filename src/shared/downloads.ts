/** Download list model + pure helpers shared by main and the renderers. */

export type DownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted'

export interface DownloadEntry {
  id: string
  url: string
  filename: string
  /** Absolute save path ('' until the target is chosen). */
  path: string
  state: DownloadState
  receivedBytes: number
  /** 0 when the server did not say. */
  totalBytes: number
  startedAt: number
  /** Session partition the download came from (retry re-downloads in the same one). */
  partition: string
  /** An interrupted item the browser can pick up again. */
  canResume?: boolean
}

export interface DownloadsPayload {
  items: DownloadEntry[]
}

export const MAX_DOWNLOADS = 500
/** Progress pushes to the renderers are coalesced to one per this many ms. */
export const DOWNLOAD_PUSH_MS = 250

/** Only `persist:` partitions are written to disk; private Spaces (`space-private-…`) stay in memory. */
export function isPersistentPartition(partition: string): boolean {
  return partition.startsWith('persist:')
}

/** Extensions that can run code or mount/install something. Open asks first. */
export const RISKY_EXTENSIONS: readonly string[] = [
  'dmg', 'pkg', 'mpkg', 'app', 'exe', 'msi', 'msp', 'bat', 'cmd', 'com', 'scr', 'sh', 'bash', 'zsh', 'command', 'tool', 'jar',
  'scpt', 'scptd', 'workflow', 'iso', 'img', 'vbs', 'vbe', 'jse', 'wsf', 'ps1', 'psm1', 'lnk', 'reg', 'apk', 'deb', 'rpm',
  'run', 'appimage', 'terminal', 'action', 'pif', 'cpl', 'hta', 'inf',
]

export function isRiskyFile(name: string): boolean {
  const base = name.replace(/\\/g, '/').split('/').pop()!.trim().toLowerCase()
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return false // no extension, or a dotfile
  return RISKY_EXTENSIONS.includes(base.slice(dot + 1))
}

export const isActive = (d: DownloadEntry): boolean => d.state === 'progressing'

export interface DownloadSummary {
  active: number
  /** 0..1 over active items with a known size; null when nothing is active or sizes are unknown. */
  fraction: number | null
}

export function summarize(items: readonly DownloadEntry[]): DownloadSummary {
  const act = items.filter(isActive)
  if (act.length === 0) return { active: 0, fraction: null }
  const known = act.filter((d) => d.totalBytes > 0)
  if (known.length === 0) return { active: act.length, fraction: null }
  const total = known.reduce((n, d) => n + d.totalBytes, 0)
  const got = known.reduce((n, d) => n + Math.min(d.receivedBytes, d.totalBytes), 0)
  return { active: act.length, fraction: Math.min(1, got / total) }
}

/** Insert (newest first) or replace by id; capped. */
export function upsertEntry(items: readonly DownloadEntry[], e: DownloadEntry): DownloadEntry[] {
  const has = items.some((x) => x.id === e.id)
  const next = has ? items.map((x) => (x.id === e.id ? e : x)) : [e, ...items]
  return next.length > MAX_DOWNLOADS ? next.slice(0, MAX_DOWNLOADS) : next
}

export function removeEntry(items: readonly DownloadEntry[], id: string): DownloadEntry[] {
  return items.filter((x) => x.id !== id)
}

/** Clear list: drops everything that is not still downloading. */
export function clearFinished(items: readonly DownloadEntry[]): DownloadEntry[] {
  return items.filter(isActive)
}

/** After a restart nothing is progressing any more. */
export function settleStale(e: DownloadEntry): DownloadEntry {
  return e.state === 'progressing' ? { ...e, state: 'interrupted', canResume: false } : e
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = n
  while (v >= 1000 && i < u.length - 1) {
    v /= 1000
    i++
  }
  return `${i === 0 || v >= 100 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

/** "3.2 MB of 10 MB" while downloading, "10 MB" when done. */
export function sizeLabel(d: DownloadEntry): string {
  if (d.state === 'completed') return formatBytes(d.totalBytes || d.receivedBytes)
  if (d.totalBytes > 0) return `${formatBytes(d.receivedBytes)} of ${formatBytes(d.totalBytes)}`
  return d.receivedBytes > 0 ? formatBytes(d.receivedBytes) : ''
}
