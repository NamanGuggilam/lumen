/**
 * Notes → My notes: notes of your own, not tied to a page. ⇧⌘E opens the right panel on a fresh note; typing saves;
 * the list shows title + snippet, newest first; search filters; a note left empty is dropped; delete removes.
 */
import { expect, test, type ElectronApplication } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test.describe.configure({ mode: 'serial' })
let app: ElectronApplication
test.beforeAll(async () => {
  app = await launchLumen({ userData: freshUserData('lumen-mynotes-'), startUrl: 'data:text/html,<title>P</title>p' })
  await expect.poll(() => ev<string>('w => w.activeTab()?.title ?? ""'), { timeout: 15_000 }).toBe('P')
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
})
const ev = <T>(src: string, arg?: unknown) =>
  app.evaluate((_e, a) => {
    const L = (globalThis as any).__lumen
    return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
  }, { src, arg }) as Promise<T>
const panel = <T>(js: string) =>
  app.evaluate(({ webContents }, src) => webContents.fromId((globalThis as any).__lumen.focused().panels.frameWebContentsId())!.executeJavaScript(src), js) as Promise<T>
const type = (sel: string, text: string) =>
  app.evaluate(({ webContents }, a) => {
    const wc = webContents.fromId((globalThis as any).__lumen.focused().panels.frameWebContentsId())!
    wc.focus()
    return wc.executeJavaScript(`document.querySelector(${JSON.stringify(a.sel)}).focus()`).then(() => {
      for (const ch of a.text) wc.sendInputEvent({ type: 'char', keyCode: ch === '\n' ? '\r' : ch })
    })
  }, { sel, text })
const titles = () => panel<string[]>(`[...document.querySelectorAll('[data-testid=my-note-item] .rl-title')].map((e) => e.textContent)`)
const myNotes = () => ev<{ text: string }[]>('(w, core) => core.myNotes()')

test('⇧⌘E opens the panel on a new note; typing saves; Back lists it with its title', async () => {
  await ev(`w => { w.run('notes.new'); return 1 }`)
  await expect.poll(() => ev<boolean>('w => w.edges.view(w.panelSide).visible')).toBe(true)
  await expect.poll(() => panel<boolean>(`!!document.querySelector('[data-testid=my-note-text]')`).catch(() => false), { timeout: 10_000 }).toBe(true)
  expect(await panel<boolean>(`document.activeElement?.dataset.testid === 'my-note-text'`)).toBe(true) // ready to type
  await type('[data-testid=my-note-text]', 'Groceries\nmilk')
  await expect.poll(async () => (await myNotes()).map((n) => n.text)).toEqual(['Groceries\nmilk'])
  await panel(`document.querySelector('[data-testid=my-note-back]').click(); 1`)
  await expect.poll(titles).toEqual(['Groceries'])
  expect(await panel<string>(`document.querySelector('[data-testid=my-note-item] .rl-host').textContent`)).toContain('milk')
})

test('a second note lists first; search filters; Esc clears the search', async () => {
  await panel(`document.querySelector('[data-testid=my-note-new]').click(); 1`)
  await expect.poll(() => panel<boolean>(`!!document.querySelector('[data-testid=my-note-text]')`)).toBe(true)
  await type('[data-testid=my-note-text]', 'ISCO derivation\nr = 6M for Schwarzschild')
  await expect.poll(async () => (await myNotes()).length).toBe(2)
  await panel(`document.querySelector('[data-testid=my-note-back]').click(); 1`)
  await expect.poll(titles).toEqual(['ISCO derivation', 'Groceries'])
  await type('[data-testid=my-notes-search]', 'schwarz')
  await expect.poll(titles).toEqual(['ISCO derivation'])
  await type('[data-testid=my-notes-search]', 'zzz')
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=notes-panel]').textContent`)).toContain('No notes match')
  await app.evaluate(({ webContents }) => webContents.fromId((globalThis as any).__lumen.focused().panels.frameWebContentsId())!.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }))
  await expect.poll(titles).toEqual(['ISCO derivation', 'Groceries'])
})

test('a new note left empty is dropped; delete removes a note; the view switch returns to This page', async () => {
  await panel(`document.querySelector('[data-testid=my-note-new]').click(); 1`)
  await expect.poll(async () => (await myNotes()).length).toBe(3)
  await panel(`document.querySelector('[data-testid=my-note-back]').click(); 1`)
  await expect.poll(async () => (await myNotes()).length).toBe(2)
  await panel(`document.querySelector('[data-testid=my-note-item] .rl-open').click(); 1`)
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=my-note-text]')?.value`)).toBe('ISCO derivation\nr = 6M for Schwarzschild')
  await panel(`document.querySelector('[data-testid=my-note-delete]').click(); 1`)
  await expect.poll(titles).toEqual(['Groceries'])
  await panel(`document.querySelector('[data-testid=notes-view-page]').click(); 1`)
  await expect.poll(() => panel<boolean>(`!!document.querySelector('[data-testid=note-text]')`)).toBe(false) // data: page has no page note
  await expect.poll(() => panel<string>(`document.querySelector('[data-testid=notes-panel]').textContent`)).toContain('Open a web page')
})
