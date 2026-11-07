import { app } from 'electron'
import { acceptLanguageList, normalizeLanguages } from '../../shared/acceptLanguage'

let cached: string[] | null = null

/**
 * The macOS preferred languages (read once; a change in System Settings applies on relaunch).
 * LUMEN_TEST_LANGUAGES (comma list) overrides it, honoured only under LUMEN_TEST, so e2e can
 * exercise a multi-language setup without touching the machine's settings.
 */
export function systemLanguages(): string[] {
  if (!cached) {
    const test = process.env.LUMEN_TEST ? process.env.LUMEN_TEST_LANGUAGES : undefined
    cached = normalizeLanguages(test ? test.split(',') : app.getPreferredSystemLanguages())
  }
  return cached
}

/** Comma list for Chromium (CDP acceptLanguage / session accept-languages). */
export function systemAcceptLanguages(): string {
  return acceptLanguageList(systemLanguages())
}
