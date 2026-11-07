import { existsSync } from 'node:fs'
import { shell } from 'electron'
import { isRiskyFile } from '../../shared/downloads'
import type { DownloadHandlers } from '../ipc'
import type { DownloadManager } from './manager'

/**
 * IPC-facing download actions. Renderers only ever pass an id; paths come from main's own list.
 * Open enforces the risky-type confirmation here, so a compromised renderer cannot skip it.
 */
export function downloadHandlers(m: DownloadManager): DownloadHandlers {
  return {
    list: () => m.list(),
    async open(id, confirmed) {
      const e = m.get(id)
      if (!e || e.state !== 'completed' || !e.path || !existsSync(e.path)) return 'missing'
      if (!confirmed && isRiskyFile(e.path)) return 'needs-confirm'
      return (await shell.openPath(e.path)) === '' ? 'opened' : 'failed'
    },
    show(id) {
      const e = m.get(id)
      if (e?.path && existsSync(e.path)) shell.showItemInFolder(e.path)
    },
    cancel: (id) => m.cancel(id),
    retry: (id) => void m.retry(id),
    remove: (id) => m.remove(id),
    clear: () => m.clear(),
  }
}
