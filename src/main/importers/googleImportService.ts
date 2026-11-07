/**
 * Wiring for "Import Google sign-in": resolves a Lumen profile to its session, runs the import, reloads
 * open Google tabs, and offers the import when a tab lands on Google's "browser may not be secure" page.
 */
import { continueUrlOf, GOOGLE_IMPORT_BROWSER_NAMES, isGoogleSignInHost, preferredSource, type GoogleImportBrowser, type GoogleImportResult } from '../../shared/googleImport'
import type { ID } from '../../shared/model'
import type { AppCore } from '../core'
import { profileRegistry } from '../profiles/registry'
import { getSession } from '../sessions'
import { googleImportSources, importGoogleSignIn } from './googleSignIn'

/** The pieces of the window controller this needs. */
export interface TabReloader {
  liveOrActive(tabId?: ID): { navigate(url: string): void; reload(hard?: boolean, fallbackUrl?: string): void } | undefined
}

const FALLBACK_URL = 'https://www.google.com/'

/** Import into a Lumen profile, then reload that profile's open Google tabs (except `skipTab`). */
export async function runGoogleImport(
  core: AppCore,
  w: TabReloader,
  p: { browser: GoogleImportBrowser; sourceProfile: string; lumenProfileId: string; scope?: 'google' | 'all' },
  skipTab?: ID,
): Promise<GoogleImportResult> {
  const profile = profileRegistry().get(p.lumenProfileId)
  if (!profile) return { ok: false, imported: 0, error: 'That profile no longer exists.' }
  const all = p.scope === 'all'
  const result = await importGoogleSignIn({ browser: p.browser, sourceProfile: p.sourceProfile, target: getSession(profile.partition), scope: p.scope })
  if (result.ok) {
    for (const tab of core.model.tabs) {
      if (tab.id === skipTab) continue
      const space = core.model.getSpace(tab.spaceId)
      if (!space || space.private || space.partition !== profile.partition) continue
      try {
        // Reload what the new sign-ins affect: every web tab of the profile for "all sites", Google tabs otherwise.
        const u = new URL(tab.url)
        if (all ? u.protocol === 'https:' || u.protocol === 'http:' : isGoogleSignInHost(u.hostname)) w.liveOrActive(tab.id)?.reload(false, tab.url)
      } catch {
        /* not a URL */
      }
    }
  }
  return result
}

/** The block-page card's Import button: import into the tab's Space's profile, then load where the tab was going. */
export async function importForTab(core: AppCore, w: TabReloader, p: { tabId: ID; browser: GoogleImportBrowser; toastId?: string }): Promise<GoogleImportResult> {
  const tab = core.model.getTab(p.tabId)
  const space = tab && core.model.getSpace(tab.spaceId)
  if (p.toastId) core.dismissToast(p.toastId)
  if (!tab || !space) return { ok: false, imported: 0, error: 'That tab is gone.' }
  if (space.private) return { ok: false, imported: 0, error: "Sign-in can't be imported into a private Space." }
  const profile = profileRegistry().byPartition(space.partition)
  if (!profile) return { ok: false, imported: 0, error: "This Space has no profile to import into." }
  const source = googleImportSources().find((s) => s.id === p.browser)
  const sourceProfile = source?.profiles.find((x) => x.email)?.id ?? source?.profiles[0]?.id
  if (!sourceProfile) return { ok: false, imported: 0, error: `No ${GOOGLE_IMPORT_BROWSER_NAMES[p.browser]} profile found.` }
  const result = await runGoogleImport(core, w, { browser: p.browser, sourceProfile, lumenProfileId: profile.id }, p.tabId)
  if (result.ok) {
    w.liveOrActive(p.tabId)?.navigate(continueUrlOf(tab.url) ?? FALLBACK_URL)
    core.pushToast({ id: `google-import-done-${p.tabId}`, kind: 'info', text: result.email ? `Signed in as ${result.email}` : `Imported ${result.imported} cookies`, archivedIds: [] })
  } else {
    core.pushToast({ id: `google-import-done-${p.tabId}`, kind: 'info', text: result.error ?? 'Import failed', archivedIds: [] })
  }
  return result
}

/** A tab just committed `url`. If it is Google's block page, show the friendly card. */
export function offerGoogleImport(core: AppCore, tabId: ID, sources = googleImportSources()): void {
  const id = `google-import-${tabId}`
  const tab = core.model.getTab(tabId)
  const space = tab && core.model.getSpace(tab.spaceId)
  if (!space) return
  if (space.private) {
    core.pushToast({ id, kind: 'info', text: "Google doesn't allow sign-in here, and sign-in can't be imported into a private Space.", archivedIds: [] })
    return
  }
  const browser = preferredSource(sources)
  if (!browser) {
    core.pushToast({ id, kind: 'info', text: "Google doesn't allow sign-in in this browser.", archivedIds: [] })
    return
  }
  const name = GOOGLE_IMPORT_BROWSER_NAMES[browser]
  core.pushToast({ id, kind: 'googleImport', text: `Google doesn't allow sign-in here. Import your sign-in from ${name}?`, archivedIds: [], tabId, googleImport: { browser, name } })
}
