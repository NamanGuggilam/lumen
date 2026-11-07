/**
 * Launch Lumen for e2e: the dev build (`.`) by default, or the PACKAGED app when LUMEN_E2E_EXE is set
 * (e.g. LUMEN_E2E_EXE=dist/mac-arm64/Lumen.app/Contents/MacOS/Lumen). LUMEN_TEST is always on, so
 * `globalThis.__lumen` is available in main either way.
 */
import { _electron as electron, expect, type ElectronApplication } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const PACKAGED_EXE = process.env.LUMEN_E2E_EXE ? resolve(process.env.LUMEN_E2E_EXE) : undefined

/** Throwaway profiles made by this test process; deleted when it exits (they filled the disk: ~8MB each). */
const created: string[] = []
let cleanupHooked = false
export function freshUserData(prefix = 'lumen-e2e-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  created.push(dir)
  if (!cleanupHooked) {
    cleanupHooked = true
    process.on('exit', () => {
      for (const d of created) {
        try {
          rmSync(d, { recursive: true, force: true })
        } catch {
          // best effort
        }
      }
    })
  }
  return dir
}

export async function launchLumen(opts: { userData: string; env?: Record<string, string>; startUrl?: string }): Promise<ElectronApplication> {
  const env = { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: opts.userData, LUMEN_START_URL: opts.startUrl ?? 'data:text/html,<title>Start</title>start', ...opts.env } as Record<string, string>
  const app = PACKAGED_EXE ? await electron.launch({ executablePath: PACKAGED_EXE, args: [], env }) : await electron.launch({ args: ['.'], env })
  // A relaunch may restore Settings as the active tab: wait for the window, not a title.
  await expect.poll(() => app.evaluate(() => !!(globalThis as any).__lumen?.focused()?.activeTab()), { timeout: 30_000 }).toBe(true)
  return app
}

/** Open Settings (optionally at a category) and return a helper that runs JS in the Settings page. */
export async function openSettings(app: ElectronApplication, category?: string): Promise<<T>(js: string) => Promise<T>> {
  await app.evaluate(() => (globalThis as any).__lumen.focused().run('settings.open'))
  const inSettings = <T>(js: string) => app.evaluate((_e, src) => (globalThis as any).__lumen.focused().activeLive().wc.executeJavaScript(src), js) as Promise<T>
  await expect.poll(() => inSettings<number>('document.querySelectorAll(".st-nav-item, nav button").length').catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(5)
  if (category) {
    await inSettings(`[...document.querySelectorAll('.st-nav-item, nav button')].find((b) => b.textContent.trim() === ${JSON.stringify(category)}).click(); 1`)
  }
  return inSettings
}
