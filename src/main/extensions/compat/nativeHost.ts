import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'

export const HOST_NOT_FOUND = 'Specified native messaging host not found.'
export const HOST_FORBIDDEN = 'Access to the specified native messaging host is forbidden.'

/** Same places electron-chrome-extensions reads (Chrome's folders + Lumen's own), for macOS / Linux. */
export function defaultHostDirs(): string[] {
  const own = join(app.getPath('userData'), 'NativeMessagingHosts')
  if (process.platform === 'darwin')
    return ['/Library/Google/Chrome/NativeMessagingHosts', join(homedir(), 'Library/Application Support/Google/Chrome/NativeMessagingHosts'), own]
  if (process.platform === 'linux') return ['/etc/opt/chrome/native-messaging-hosts', join(homedir(), '.config/google-chrome/NativeMessagingHosts'), own]
  return [own]
}

export type HostCheck = { ok: true } | { ok: false; error: string }

/** Can this extension talk to this host? Mirrors the library's launch rules so failures are reported, not silent. */
export async function checkNativeHost(application: string, extensionId: string, dirs: string[]): Promise<HostCheck> {
  if (!/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(application)) return { ok: false, error: HOST_NOT_FOUND }
  for (const dir of dirs) {
    let cfg: { path?: unknown; allowed_origins?: unknown; type?: unknown }
    try {
      cfg = JSON.parse(await fs.readFile(join(dir, `${application}.json`), 'utf8'))
    } catch {
      continue
    }
    if (cfg.type !== 'stdio' || typeof cfg.path !== 'string') continue
    if (!Array.isArray(cfg.allowed_origins) || !cfg.allowed_origins.includes(`chrome-extension://${extensionId}/`)) return { ok: false, error: HOST_FORBIDDEN }
    try {
      if (!(await fs.stat(cfg.path)).isFile()) return { ok: false, error: HOST_NOT_FOUND }
    } catch {
      return { ok: false, error: HOST_NOT_FOUND }
    }
    return { ok: true }
  }
  return { ok: false, error: HOST_NOT_FOUND }
}
