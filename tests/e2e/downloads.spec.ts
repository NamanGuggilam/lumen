import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
let server: Server
let base = ''
let dir = ''
let slowHits = 0
const page = `data:text/html,${encodeURIComponent('<title>Web</title>web')}`

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/ok.txt') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 11, 'content-disposition': 'attachment; filename="ok.txt"' })
      res.end('hello world')
    } else if (req.url === '/Setup.dmg') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 4, 'content-disposition': 'attachment; filename="Setup.dmg"' })
      res.end('dmg!')
    } else if (req.url === '/slow.bin') {
      // First request stalls mid-body (so it can be cancelled); later ones finish at once (the retry).
      const first = ++slowHits === 1
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 200_000, 'content-disposition': 'attachment; filename="slow.bin"' })
      res.write(Buffer.alloc(50_000, 1))
      if (!first) res.end(Buffer.alloc(150_000, 1))
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  dir = mkdtempSync(join(tmpdir(), 'lumen-dl-out-'))
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, LUMEN_TEST: '1', LUMEN_USER_DATA: mkdtempSync(join(tmpdir(), 'lumen-dl-')), LUMEN_START_URL: page },
  })
  await expect.poll(() => app.evaluate(() => (globalThis as any).__lumen?.focused()?.activeTab()?.title ?? ''), { timeout: 20_000 }).toBe('Web')
})
test.afterAll(async () => {
  await app?.close()
  server?.closeAllConnections()
  server?.close()
})

const ev = <T>(src: string) =>
  app.evaluate((_e, s) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'dl', `return (${s})(w, core, dl)`)(L.focused(), L.core, L.downloads)
  }, src) as Promise<T>
const list = () => ev<{ id: string; filename: string; state: string; path: string; receivedBytes: number; partition: string }[]>('(w, core, dl) => dl.list()')
const inPage = <T>(js: string) => ev<T>(`w => w.activeLive().wc.executeJavaScript(${JSON.stringify(js)})`)
/** Always from the web tab (the active tab may be the internal downloads page). */
const startDownload = (path: string) =>
  ev(`(w, core) => w.views.get(core.model.tabs.find((t) => !t.url.startsWith('lumen://')).id).wc.downloadURL(${JSON.stringify(base + path)})`)
/** Sidebar indicator exists in the chrome view or in the overlay (floating sidebar). */
const indicator = () =>
  ev<boolean>(
    `async w => { for (const v of [w.chrome, w.overlay]) if (await v.webContents.executeJavaScript('!!document.querySelector("[data-testid=downloads-indicator]")')) return true; return false }`,
  )

test('a download lands in the chosen folder and the list tracks it', async () => {
  await ev(`(w, core) => core.setSettings({ downloads: { directory: ${JSON.stringify(dir)} } })`)
  await startDownload('/ok.txt')
  await expect.poll(async () => (await list()).find((d) => d.filename === 'ok.txt')?.state, { timeout: 15_000 }).toBe('completed')
  const d = (await list()).find((x) => x.filename === 'ok.txt')!
  expect(d.path).toBe(join(dir, 'ok.txt'))
  expect(d.partition.startsWith('persist:')).toBe(true)
  expect(readFileSync(d.path, 'utf8')).toBe('hello world')
})

test('idle: no sidebar indicator', async () => {
  await expect.poll(indicator, { timeout: 10_000 }).toBe(false) // the ok.txt ring fades out
})

test('an in-progress download shows the sidebar indicator; the downloads page lists rows', async () => {
  await startDownload('/slow.bin')
  await expect.poll(async () => (await list()).find((d) => d.filename === 'slow.bin')?.state, { timeout: 15_000 }).toBe('progressing')
  await expect.poll(indicator, { timeout: 10_000 }).toBe(true)

  await ev('w => w.run("downloads.open")')
  expect(await ev<string>('w => w.activeTab().url')).toBe('lumen://downloads')
  await ev('w => w.run("downloads.open")') // focuses, does not duplicate
  expect(await ev<number>('(w, core) => core.model.tabs.filter((t) => t.url === "lumen://downloads").length')).toBe(1)
  await expect.poll(() => inPage<number>('document.querySelectorAll("[data-testid=download-row]").length'), { timeout: 15_000 }).toBe(2)
  const text = await inPage<string>('document.body.innerText')
  expect(text).toContain('slow.bin')
  expect(text).toContain('ok.txt')
  expect(text).toContain(base.replace('http://', ''))
})

test('cancel, then retry downloads it again in the same partition', async () => {
  const before = (await list()).find((d) => d.filename === 'slow.bin')!
  await inPage(`document.querySelector('[data-state=progressing] button[aria-label=Cancel]').click()`)
  await expect.poll(async () => (await list()).find((d) => d.id === before.id)?.state, { timeout: 10_000 }).toBe('cancelled')
  await expect.poll(indicator, { timeout: 10_000 }).toBe(false) // fades out, then unmounts
  await inPage(`document.querySelector('[data-state=cancelled] button[aria-label=Retry]').click()`)
  await expect.poll(async () => (await list()).filter((d) => d.filename.startsWith('slow')).map((d) => d.state), { timeout: 15_000 }).toEqual(['completed'])
  const after = (await list()).find((d) => d.filename.startsWith('slow'))!
  expect(after.id).not.toBe(before.id)
  expect(after.partition).toBe(before.partition)
  expect(existsSync(after.path)).toBe(true)
})

test('risky files ask first; main enforces it too', async () => {
  await startDownload('/Setup.dmg')
  await expect.poll(async () => (await list()).find((d) => d.filename === 'Setup.dmg')?.state, { timeout: 15_000 }).toBe('completed')
  const id = (await list()).find((d) => d.filename === 'Setup.dmg')!.id
  // Main refuses to open it without confirmation, whatever the renderer does.
  expect(await inPage<string>(`window.browserAPI.invoke('downloads:open', { id: ${JSON.stringify(id)} })`)).toBe('needs-confirm')
  // The page shows its inline confirm (never window.confirm). We cancel, so nothing is opened.
  await inPage(`[...document.querySelectorAll('[data-testid=download-row]')].find((r) => r.innerText.includes('Setup.dmg')).querySelector('button[aria-label=Open]').click()`)
  await expect.poll(() => inPage<string>(`document.querySelector('[role=alertdialog]')?.innerText ?? ''`)).toContain('Open anyway')
  await inPage(`[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.innerText === 'Cancel').click()`)
  await expect.poll(() => inPage<boolean>(`!document.querySelector('[role=alertdialog]')`)).toBe(true)
})

test('remove and clear list', async () => {
  const n = (await list()).length
  await inPage(`document.querySelector('button[aria-label="Remove from list"]').click()`)
  await expect.poll(async () => (await list()).length).toBe(n - 1)
  await inPage(`[...document.querySelectorAll('button')].find((b) => b.innerText === 'Clear list').click()`)
  await expect.poll(async () => (await list()).length).toBe(0)
})

test('the downloads page cannot navigate to the web', async () => {
  await inPage(`location.href = 'https://example.com/'`).catch(() => {})
  await new Promise((r) => setTimeout(r, 1000))
  expect(await inPage<string>('location.protocol')).not.toBe('https:')
  expect(await ev<string>('w => w.activeTab().url')).toBe('lumen://downloads')
})
