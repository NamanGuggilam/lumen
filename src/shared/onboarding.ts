/** First-run onboarding: shared types and pure step logic (no Electron). */

export const WELCOME_URL = 'lumen://welcome'

export type OnboardingStep = 'name' | 'import' | 'spaces' | 'music' | 'browser'

/** Steps in order. The default-browser step exists only in packaged builds. */
export function onboardingSteps(defaultBrowserAvailable: boolean): OnboardingStep[] {
  const steps: OnboardingStep[] = ['name', 'import', 'spaces', 'music']
  if (defaultBrowserAvailable) steps.push('browser')
  return steps
}

/** Chromium-based browsers Lumen can import from, in the order they're offered (Vivaldi first). */
export const IMPORT_BROWSERS = [
  { id: 'vivaldi', name: 'Vivaldi' },
  { id: 'chrome', name: 'Chrome' },
  { id: 'brave', name: 'Brave' },
  { id: 'edge', name: 'Edge' },
] as const
export type BrowserId = (typeof IMPORT_BROWSERS)[number]['id']
export const BROWSER_IDS = IMPORT_BROWSERS.map((b) => b.id) as [BrowserId, ...BrowserId[]]

export interface ImportSource {
  id: BrowserId
  name: string
  profiles: ChromeProfileInfo[]
}

export interface ChromeProfileInfo {
  /** Directory name inside the browser's data folder ("Default", "Profile 1"). */
  id: string
  /** Display name from the browser's Local State, else the directory name. */
  name: string
  hasBookmarks: boolean
  hasHistory: boolean
  /** Links in Vivaldi's Trash (absent when none). Imported only if the user ticks the box. */
  trashBookmarks?: number
}

export interface OnboardingInfo {
  /** Installed browsers that have a profile with bookmarks or history (empty = nothing to import). */
  browsers: ImportSource[]
  defaultBrowser: { available: boolean; isDefault: boolean }
}

export interface ChromeImportResult {
  ok: boolean
  bookmarks: number
  folders: number
  history: number
  error?: string
}

export interface DefaultBrowserResult {
  ok: boolean
  isDefault: boolean
  message: string
}
