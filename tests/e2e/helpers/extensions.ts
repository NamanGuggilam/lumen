import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'

/** Ids of the local fixture extensions (their manifests carry a fixed `key`). Never fetched from the Web Store. */
export const FIX = {
  basic: 'gnclhdogcmalbkchcnafnnhgbbpcdipl',
  clicky: 'ohokdogkhkmppiabjpllmiopjlkngelj',
  proxy: 'dnnpffloonhnkhcbooeldjeipmddilbf',
  optproxy: 'bggoimabcenjpkigjfllpijckkbokdjl',
  plainA: 'cmfjjbejbboendeoopbamomabpdklalj',
  plainB: 'jfidgcinlackgodaglajjpocajgffhgn',
} as const
export type FixName = keyof typeof FIX

export const fixtureDir = (name: FixName): string => join(process.cwd(), 'tests/fixtures/extensions', name)
export const fixtureMap = (): Record<string, string> => Object.fromEntries((Object.keys(FIX) as FixName[]).map((n) => [FIX[n], fixtureDir(n)]))

export async function launch(userData: string, startUrl: string): Promise<ElectronApplication> {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: userData, LUMEN_START_URL: startUrl } })
  const t0 = Date.now()
  while (Date.now() - t0 < 40_000 && !(await app.evaluate(() => !!(globalThis as any).__lumen?.extensions))) await new Promise((r) => setTimeout(r, 200))
  await app.evaluate(({}, map) => (globalThis as any).__lumen.extensions.useFixtures(map), fixtureMap())
  return app
}

/** The first normal Space's profile id (interim registry: the partition). */
export const profileId = (app: ElectronApplication): Promise<string> =>
  app.evaluate(() => (globalThis as any).__lumen.core.model.spaces.find((s: any) => !s.private).partition)

/** A tiny local web server so content scripts (which need http) can run. */
export function serve(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => {
      res.setHeader('content-type', 'text/html')
      res.end('<!doctype html><title>Fixture page</title><body>fixture page</body>')
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` })
    })
  })
}

export const activeTitle = (app: ElectronApplication): Promise<string> =>
  app.evaluate(() => (globalThis as any).__lumen.focused()?.activeTab()?.title ?? '')
