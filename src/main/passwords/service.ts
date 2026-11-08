/**
 * Settings → Passwords actions that need Electron: Touch ID before a password is shown or copied, the clipboard
 * (cleared after a minute if it still holds the password), and the CSV import (file picker; optional Trash).
 */
import { readFile, stat, unlink } from 'node:fs/promises'
import { clipboard, dialog, shell, systemPreferences, type BaseWindow } from 'electron'
import { cleanEntry, loginSite, parsePasswordCsv, type PasswordImportResult } from '../../shared/passwords'
import type { PasswordStore } from './store'

/** How long a copied password stays on the clipboard. */
export const CLIPBOARD_CLEAR_MS = 60_000
/** Biggest CSV export Lumen reads. */
const CSV_MAX_BYTES = 20 * 1024 * 1024

/** Touch ID on Macs that have it; tests (LUMEN_TEST) skip it. Other Macs: allowed (macOS login already guards them). */
export async function confirmOwner(reason: string): Promise<boolean> {
  if (process.env.LUMEN_TEST) return process.env.LUMEN_TEST_DENY_TOUCHID !== '1'
  if (process.platform !== 'darwin' || !systemPreferences.canPromptTouchID()) return true
  try {
    await systemPreferences.promptTouchID(reason)
    return true
  } catch {
    return false
  }
}

export async function revealPassword(store: PasswordStore, id: string): Promise<string | null> {
  const l = store.get(id)
  if (!l || !(await confirmOwner(`show your password for ${loginSite(l.origin)}`))) return null
  return store.password(id)
}

let clearTimer: NodeJS.Timeout | null = null
export async function copyPassword(store: PasswordStore, id: string): Promise<boolean> {
  const l = store.get(id)
  if (!l || !(await confirmOwner(`copy your password for ${loginSite(l.origin)}`))) return false
  const pw = store.password(id)
  if (pw === null) return false
  clipboard.writeText(pw)
  if (clearTimer) clearTimeout(clearTimer)
  clearTimer = setTimeout(() => {
    clearTimer = null
    void Promise.resolve(clipboard.readText()).then((now) => {
      if (now === pw) clipboard.clear()
    })
  }, CLIPBOARD_CLEAR_MS)
  return true
}

export function addPassword(store: PasswordStore, p: { url: string; username: string; password: string }): { ok: boolean; error?: string } {
  if (!store.available) return { ok: false, error: 'Secure storage is not available on this Mac.' }
  const e = cleanEntry(p)
  if (!e) return { ok: false, error: 'Enter a website (https://…) and a password.' }
  store.save(e)
  return { ok: true }
}

/** Pick a password CSV (Chrome, Vivaldi, Safari, Bitwarden, 1Password, Firefox exports) and import it. */
export async function importCsv(store: PasswordStore, win: BaseWindow | null, opts: { trash: boolean; path?: string }): Promise<PasswordImportResult | null> {
  if (!store.available) return { ok: false, added: 0, updated: 0, skipped: 0, error: 'Secure storage is not available on this Mac.' }
  let path = opts.path
  if (!path) {
    const r = await (win ? dialog.showOpenDialog(win, { title: 'Import passwords from a CSV file', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] }) : dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] }))
    if (r.canceled || !r.filePaths[0]) return null
    path = r.filePaths[0]
  }
  try {
    if ((await stat(path)).size > CSV_MAX_BYTES) return { ok: false, added: 0, updated: 0, skipped: 0, error: 'That file is too large to be a password export.' }
    const parsed = parsePasswordCsv(await readFile(path, 'utf8'))
    if (!parsed) return { ok: false, added: 0, updated: 0, skipped: 0, error: 'That file is not a password export (it needs url and password columns).' }
    const r = store.saveAll(parsed.entries)
    let trashed = false
    if (opts.trash && (r.added || r.updated || r.skipped)) {
      try {
        // Test runs never touch the owner's real Trash.
        if (process.env.LUMEN_TEST) await unlink(path)
        else await shell.trashItem(path)
        trashed = true
      } catch {
        trashed = false
      }
    }
    return { ok: true, added: r.added, updated: r.updated, skipped: r.skipped + parsed.skipped, trashed }
  } catch (e) {
    return { ok: false, added: 0, updated: 0, skipped: 0, error: `Could not read that file (${e instanceof Error ? e.message : 'unknown error'}).` }
  }
}
