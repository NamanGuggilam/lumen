/**
 * Dock icon choice (Settings → Appearance → App icon). The bundle icon (Finder, Dock while Lumen isn't
 * running) is always C "Serif L"; while Lumen runs, the Dock shows the chosen icon via app.dock.setIcon.
 * Applied on launch and whenever the setting changes. macOS only (no-op elsewhere).
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Settings } from '../shared/settings'

export type AppIconChoice = Settings['appearance']['appIcon']

/** Where the icon PNGs live: packaged -> Contents/Resources/app-icons (extraResources); dev -> <repo>/resources/app-icons. */
export function appIconDir(isPackaged: boolean, resourcesPath: string, appPath: string): string {
  return isPackaged ? join(resourcesPath, 'app-icons') : join(appPath, 'resources', 'app-icons')
}

let current: AppIconChoice | null = null
/** The icon last applied to the Dock (tests read this). */
export function currentAppIcon(): AppIconChoice | null {
  return current
}

export interface DockLike {
  setIcon(image: string): void
}

/** Apply `choice` to the Dock. Returns the file used, or null when skipped (not macOS, no dock, missing file). */
export function applyAppIcon(choice: AppIconChoice, o: { platform: string; dock: DockLike | undefined; dir: string; exists?: (p: string) => boolean }): string | null {
  if (o.platform !== 'darwin' || !o.dock) return null
  const file = join(o.dir, `${choice}.png`)
  if (!(o.exists ?? existsSync)(file)) return null
  if (current === choice) return file
  o.dock.setIcon(file)
  current = choice
  return file
}
