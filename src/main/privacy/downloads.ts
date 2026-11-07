import { existsSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { dialog, type BaseWindow, type DownloadItem, type Session } from 'electron'
import type { Settings } from '../../shared/settings'

/** Strip path separators / control chars so a server-supplied name can't escape the folder. */
export function sanitizeFilename(name: string): string {
  const base = basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim()
  return base && base !== '.' && base !== '..' ? base : 'download'
}

/** "a.tar.gz" -> ["a", ".tar.gz"]; "a.txt" -> ["a", ".txt"]; ".bashrc" -> [".bashrc", ""]. */
export function splitExtension(name: string): [string, string] {
  const m = /^(.+?)(\.tar\.[A-Za-z0-9]+)$/.exec(name)
  if (m) return [m[1]!, m[2]!]
  const ext = extname(name)
  return ext && ext !== name ? [name.slice(0, -ext.length), ext] : [name, '']
}

/** First of `name`, `name (1).ext`, `name (2).ext`... for which `exists` is false. */
export function uniqueFilename(name: string, exists: (candidate: string) => boolean): string {
  const clean = sanitizeFilename(name)
  if (!exists(clean)) return clean
  const [stem, ext] = splitExtension(clean)
  for (let i = 1; ; i++) {
    const c = `${stem} (${i})${ext}`
    if (!exists(c)) return c
  }
}

export interface DownloadDeps {
  /** app.getPath('downloads') */
  defaultDirectory: () => string
  exists?: (path: string) => boolean
  /** Every download, after its save path is decided (the download manager tracks it). */
  onItem?: (item: DownloadItem, partition: string) => void
  /** Partition of the session being configured. */
  partition?: string
}

const configured = new WeakSet<Session>()

/** Resolve the target folder from settings. */
export function downloadDirectory(s: Settings, deps: DownloadDeps): string {
  return s.downloads.directory.trim() || deps.defaultDirectory()
}

/**
 * Hook `will-download` on a session (idempotent). askWhereToSave=false: save straight into the
 * folder with a unique name. true: Electron's native dialog opens, defaulting to that folder.
 */
export function configureDownloads(session: Session, getSettings: () => Settings, deps: DownloadDeps): void {
  if (configured.has(session)) return
  configured.add(session)
  const exists = deps.exists ?? existsSync
  const reserved = new Set<string>() // names claimed by in-flight downloads
  session.on('will-download', (_e, item) => {
    const s = getSettings()
    const dir = downloadDirectory(s, deps)
    const name = uniqueFilename(item.getFilename(), (n) => reserved.has(join(dir, n)) || exists(join(dir, n)))
    const path = join(dir, name)
    if (s.downloads.askWhereToSave) {
      item.setSaveDialogOptions({ defaultPath: path })
      deps.onItem?.(item, deps.partition ?? '')
      return
    }
    reserved.add(path)
    item.once('done', () => reserved.delete(path))
    item.setSavePath(path)
    deps.onItem?.(item, deps.partition ?? '')
  })
}

/** Native folder picker; null when cancelled. */
export async function chooseDirectory(window: BaseWindow | null | undefined, defaultPath?: string): Promise<string | null> {
  const opts = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[], defaultPath }
  const r = window ? await dialog.showOpenDialog(window, opts) : await dialog.showOpenDialog(opts)
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
}
