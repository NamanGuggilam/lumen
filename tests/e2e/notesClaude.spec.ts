/**
 * Right panel: page Notes (saved per page as you type, listed under "Other page notes", none in Incognito) and the
 * built-in Claude panel's "Ask about this page" (the page text lands in Claude's message box; your clipboard is
 * restored). A local page stands in for claude.ai: tests never load the real site.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let server: Server
let base = ''
let app: ElectronApplication

test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    if (req.url?.startsWith('/claude')) return void res.end('<title>Fake Claude</title><div contenteditable="true" id="box" style="min-height:40px"></div>')
    res.end(`<title>Paper ${req.url}</title><p>Kerr-Newman ISCO depends on spin and charge.</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  app = await launchLumen({ userData: freshUserData('lumen-notes-'), startUrl: base + '/kerr', env: { LUMEN_TEST_CLAUDE_URL: base + '/claude' } })
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Paper /kerr')
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  server?.close()
})

const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate((_e, a) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
  }, { src, arg }) as Promise<T>
const panel = <T>(js: string) =>
  app.evaluate(({ webContents }, src) => {
    const id = (globalThis as any).__lumen.focused().panels.frameWebContentsId()
    return webContents.fromId(id)!.executeJavaScript(src)
  }, js) as Promise<T>
/** Type into the notes box like a person (trusted input in the panel frame). */
const typeNote = (text: string) =>
  app.evaluate(({ webContents }, t) => {
    const wc = webContents.fromId((globalThis as any).__lumen.focused().panels.frameWebContentsId())!
    wc.focus()
    return wc.executeJavaScript(`document.querySelector('[data-testid=note-text]').focus()`).then(() => {
      for (const ch of t) wc.sendInputEvent({ type: 'char', keyCode: ch })
    })
  }, text)

test('Notes: per page, saved as you type, listed for other pages, opens them', async () => {
  await ev(`w => { if (!w.edges.view(w.panelSide).visible) w.edges.toggle(w.panelSide); w.panels.select('notes'); return 1 }`)
  await expect.poll(() => panel<boolean>(`!!document.querySelector('[data-testid=note-text]')`).catch(() => false), { timeout: 10_000 }).toBe(true)
  await typeNote('ISCO shrinks with spin')
  await expect.poll(() => ev<string | null>(`(w, core, u) => core.note(u)?.text ?? null`, base.replace('http://', 'http://') + '/kerr')).toBe('ISCO shrinks with spin')
  // Another page: an empty note, and the first one listed under Other notes.
  await ev(`(w, core, u) => { core.model.createTab({ url: u }) }`, base + '/epr')
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Paper /epr')
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=note-text]')?.value ?? 'x'`)).toBe('')
  await expect.poll(() => panel<string[]>(`[...document.querySelectorAll('[data-testid=note-item] .rl-title')].map((e) => e.textContent)`)).toEqual(['Paper /kerr'])
  // Back to the first page: its note is there.
  await panel(`document.querySelector('[data-testid=note-item] .rl-open').click(); 1`)
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Paper /kerr')
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=note-text]')?.value`)).toBe('ISCO shrinks with spin')
})

test('Notes are off in Incognito', async () => {
  await ev(`(w, core, u) => { const sp = core.model.createSpace({ name: 'Inc', color: '#888888', private: true }); core.model.activateSpace(sp.id); core.model.createTab({ spaceId: sp.id, url: u }) }`, base + '/secret')
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=notes-panel]')?.textContent ?? ''`)).toContain('Notes are off in Incognito')
  await ev(`(w, core) => core.model.activateSpace(core.model.spaces.find((s) => !s.private && (s.kind ?? 'normal') === 'normal').id)`)
})

test('Claude: Ask about this page puts the page into the message box and restores the clipboard', async () => {
  await ev(`(w, core, u) => { const t = core.model.openTabs.find((x) => x.url === u); core.model.activateTab(t.id) }`, base + '/kerr')
  await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""')).toBe('Paper /kerr')
  await app.evaluate(({ clipboard }) => clipboard.writeText('my earlier copy'))
  await ev(`w => { w.run('page.askClaude'); return 1 }`)
  const claude = <T>(js: string) =>
    app.evaluate(({ webContents }, src) => {
      const id = (globalThis as any).__lumen.focused().panels.webContentsIdOf('claude')
      return id === null ? null : webContents.fromId(id)!.executeJavaScript(src)
    }, js) as Promise<T>
  await expect.poll(() => claude<string>(`document.querySelector('#box')?.innerText ?? ''`).catch(() => ''), { timeout: 15_000 }).toContain('Kerr-Newman ISCO depends on spin and charge.')
  expect(await claude<string>(`document.querySelector('#box').innerText`)).toContain(`Paper /kerr`)
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 3000 }).toBe('my earlier copy')
})
