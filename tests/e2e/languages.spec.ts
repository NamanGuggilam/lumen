import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { acceptLanguageHeader } from '../../src/shared/acceptLanguage'
import { freshUserData, launchLumen } from './helpers/launch'

let server: Server
let origin = ''
const seen: { url: string; al: string | undefined }[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', al: req.headers['accept-language'] as string | undefined })
    res.setHeader('content-type', 'text/html')
    res.end('<title>Lang</title>lang')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server?.close())

async function probe(env: Record<string, string>) {
  seen.length = 0
  const app = await launchLumen({ userData: freshUserData('lumen-lang-'), env, startUrl: `${origin}/main` })
  try {
    await expect.poll(() => seen.some((s) => s.url === '/main'), { timeout: 20_000 }).toBe(true)
    const r = await app.evaluate(async ({ app: a }) => {
      const wc = (globalThis as any).__lumen.focused().activeLive().wc
      await new Promise((res) => setTimeout(res, 500))
      const languages = await wc.executeJavaScript('navigator.languages')
      const viaFetch = await wc.executeJavaScript(`fetch('/sub').then(() => 1)`)
      return { languages, viaFetch, system: a.getPreferredSystemLanguages() }
    })
    return { ...r, headers: seen.map((s) => s.al) }
  } finally {
    await app.close()
  }
}

test('multi-language list reaches navigator.languages and Accept-Language with q-values', async () => {
  const r = await probe({ LUMEN_TEST_LANGUAGES: 'fr-FR,en-US,de' })
  expect(r.languages).toEqual(['fr-FR', 'en-US', 'de'])
  const want = acceptLanguageHeader(['fr-FR', 'en-US', 'de'])
  expect(want).toBe('fr-FR,en-US;q=0.9,de;q=0.8')
  expect(r.headers.filter((h) => h !== undefined).every((h) => h === want)).toBe(true)
  expect(r.headers).toContain(want)
})

test('by default navigator.languages and the header equal the macOS preferred languages', async () => {
  const r = await probe({})
  expect(r.languages).toEqual(r.system.map((s: string) => s.replace(/^zh-Hans-/, 'zh-').replace(/^zh-Hant-/, 'zh-')).filter((v: string, i: number, a: string[]) => a.indexOf(v) === i))
  expect(r.headers.every((h) => h === acceptLanguageHeader(r.system))).toBe(true)
})
