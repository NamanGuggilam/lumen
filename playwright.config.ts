import { _electron, defineConfig } from '@playwright/test'

/**
 * Playwright drives the app's main process through Node's inspector, which can run a test's `evaluate` in the
 * middle of other main-process JS (an inspector interrupt). If that lands while better-sqlite3 is still building a
 * query's rows, any DB call in the evaluate throws "This database connection is busy executing a query". Real use
 * has no inspector, so this is a harness race: retry that one error briefly. (This file loads in every worker.)
 */
const BUSY = /database connection is busy executing a query/
const launch = _electron.launch.bind(_electron)
_electron.launch = (async (...args: Parameters<typeof launch>) => {
  const app = await launch(...args)
  const evaluate = app.evaluate.bind(app) as (...a: unknown[]) => Promise<unknown>
  ;(app as { evaluate: unknown }).evaluate = async (...a: unknown[]) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await evaluate(...a)
      } catch (e) {
        if (attempt >= 4 || !BUSY.test(String(e))) throw e
        await new Promise((r) => setTimeout(r, 25))
      }
    }
  }
  return app
}) as typeof _electron.launch

export default defineConfig({ testDir: 'tests/e2e', timeout: 60_000, workers: 1, reporter: 'list' })
