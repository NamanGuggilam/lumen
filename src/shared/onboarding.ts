/** First-run onboarding: shared types and pure step logic (no Electron). */

export const WELCOME_URL = 'lumen://welcome'

export type OnboardingStep = 'name' | 'import' | 'spaces' | 'music' | 'browser'

/** Steps in order. The default-browser step exists only in packaged builds. */
export function onboardingSteps(defaultBrowserAvailable: boolean): OnboardingStep[] {
  const steps: OnboardingStep[] = ['name', 'import', 'spaces', 'music']
  if (defaultBrowserAvailable) steps.push('browser')
  return steps
}

export interface ChromeProfileInfo {
  /** Directory name inside the Chrome folder ("Default", "Profile 1"). */
  id: string
  /** Display name from Chrome's Local State, else the directory name. */
  name: string
  hasBookmarks: boolean
  hasHistory: boolean
}

export interface OnboardingInfo {
  chrome: { found: boolean; profiles: ChromeProfileInfo[] }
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
