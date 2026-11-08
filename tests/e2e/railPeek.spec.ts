/** Rail peek: hold ⌘ over another Space's rail icon to see its tabs over the column; click one to go there. */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('⌘-hover peeks at a Space; leaving ends it; clicking a peeked tab switches to it', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-railpeek-'), startUrl: 'data:text/html,<title>Home</title>home' })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, a) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${a.src})(w, core, arg)`)(L.focused(), L.core, a.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) await ev(`w => w.run('sidebar.toggle')`)
    const other = await ev<{ space: string; tab: string }>(`(w, core) => {
      const sp = core.model.spaces.filter((s) => (s.kind ?? 'normal') === 'normal' && s.id !== core.model.activeSpaceId)[0]
      const t = core.model.createTab({ spaceId: sp.id, url: 'data:text/html,<title>Peeked Paper</title>p', activate: false })
      return { space: sp.id, tab: t.id }
    }`)
    const icon = `.sb-rail [data-space-id="${other.space}"]`
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('${icon}')`)).toBe(true)
    const move = (meta: boolean) => chrome(`document.querySelector('${icon}').dispatchEvent(new MouseEvent('mousemove', { bubbles: true, metaKey: ${meta} })); 1`)

    // Without ⌘: nothing.
    await move(false)
    await new Promise((r) => setTimeout(r, 200))
    expect(await chrome<boolean>(`!!document.querySelector('[data-testid=rail-peek]')`)).toBe(false)

    // With ⌘: that Space's tabs over the column; the active Space is unchanged.
    const active = await ev<string>('(w, core) => core.model.activeSpaceId')
    await move(true)
    await expect.poll(() => chrome<string>(`document.querySelector('[data-testid=rail-peek]')?.textContent ?? ''`)).toContain('Peeked Paper')
    expect(await ev<string>('(w, core) => core.model.activeSpaceId')).toBe(active)

    // Leaving the icon (and not entering the peek) ends it.
    await chrome(`document.querySelector('${icon}').dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); 1`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid=rail-peek]')`)).toBe(false)

    // Peek again, click the tab: it and its Space become active, the peek closes.
    await move(true)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid=rail-peek] [data-dnd-row="${other.tab}"]')`)).toBe(true)
    await chrome(`document.querySelector('[data-testid=rail-peek] [data-dnd-row="${other.tab}"]').click(); 1`)
    await expect.poll(() => ev<string>('(w, core) => core.model.activeTabId')).toBe(other.tab)
    expect(await ev<string>('(w, core) => core.model.activeSpaceId')).toBe(other.space)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('[data-testid=rail-peek]')`)).toBe(false)
  } finally {
    await app.close()
  }
})
