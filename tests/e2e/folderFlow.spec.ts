/**
 * SigmaOS-style folders: a new or opened folder (or the tab you're on inside one) receives new tabs; a sidebar tab
 * dragged onto a folder row goes into it. Real pointer input through the chrome view.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('new folder receives new pages; dragging a page onto a folder puts it inside', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-folderflow-'), startUrl: 'data:text/html,<title>Start</title>start' })
  try {
    const ev = <T>(src: string) =>
      app.evaluate((_e, s) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', `return (${s})(w, core)`)(L.focused(), L.core)
      }, src) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`w => w.chrome.webContents.executeJavaScript(${JSON.stringify(js)})`)
    for (let i = 0; i < 3 && (await ev<string>(`w => w.edgeView('left').mode`)) !== 'pinned'; i++) await ev(`w => w.run('sidebar.toggle')`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('.sb-cur [data-testid="header-plus"]')`)).toBe(true)
    const loose = await ev<string>(`(w, core) => core.model.createTab({ url: 'data:text/html,<title>Loose</title>x', activate: false }).id`)

    // New Folder button -> inline rename -> Enter.
    await chrome(`document.querySelector('.sb-cur [data-testid="header-plus"]').click()`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('input[aria-label="Folder name"]')`)).toBe(true)
    await chrome(`(() => { const i = document.querySelector('input[aria-label="Folder name"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'UARK'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1 })()`)
    const folderId = await ev<string>(`(w, core) => core.model.folders.find((f) => f.name === 'UARK')?.id`)
    expect(folderId).toBeTruthy()

    // "+ New Page" opens the palette; what you open from it lands inside the folder.
    await chrome(`document.querySelector('.sb-cur [data-testid="new-tab-row"]').click()`)
    await expect.poll(() => ev<string | null>('w => w.overlayHost.kind')).toBe('palette')
    await ev(`w => { w.executePalette({ kind: 'go', url: 'data:text/html,<title>Gradebook</title>g' }); return 1 }`)
    await expect.poll(() => ev<number>(`(w, core) => core.model.openTabs.filter((t) => t.folderId === ${JSON.stringify(folderId)}).length`)).toBe(1)

    // Drag the loose page onto the folder row (real pointer events in the chrome view).
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('.sb-cur [data-dnd-row="${loose}"]')`)).toBe(true)
    const pts = await chrome<{ from: { x: number; y: number } }>(`(() => {
      const r = document.querySelector('.sb-cur [data-dnd-row="${loose}"]').getBoundingClientRect()
      return { from: { x: r.x + r.width / 2, y: r.y + r.height / 2 } }
    })()`)
    // Press and start dragging, then aim at the folder where it is NOW (the list can shift once a drag starts).
    await ev(`async (w) => {
      const wc = w.chrome.webContents
      void ${JSON.stringify(pts.from)}
      await new Promise((r) => setTimeout(r, 300)) // let the list settle (the folder just gained a page)
      const f = await wc.executeJavaScript("(() => { const r = document.querySelector('.sb-cur [data-dnd-row=\\"${loose}\\"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()")
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(f.x), y: Math.round(f.y) })
      await new Promise((r) => setTimeout(r, 50))
      wc.sendInputEvent({ type: 'mouseDown', x: Math.round(f.x), y: Math.round(f.y), button: 'left', clickCount: 1 })
      for (let i = 1; i <= 4; i++) {
        await new Promise((r) => setTimeout(r, 20))
        wc.sendInputEvent({ type: 'mouseMove', x: Math.round(f.x), y: Math.round(f.y - i * 4), button: 'left', modifiers: ['leftButtonDown'] })
      }
      await new Promise((r) => setTimeout(r, 60))
      const t = await wc.executeJavaScript("(() => { const r = document.querySelector('.sb-cur [data-dnd-row=\\"${folderId}\\"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()")
      for (let i = 1; i <= 10; i++) {
        await new Promise((r) => setTimeout(r, 20))
        wc.sendInputEvent({ type: 'mouseMove', x: Math.round(t.x), y: Math.round(f.y - 16 + ((t.y - f.y + 16) * i) / 10), button: 'left', modifiers: ['leftButtonDown'] })
      }
      // Hold over the folder until it shows as the drop target (re-aim if the list moved), then release.
      let at = t
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 40))
        if (await wc.executeJavaScript("!!document.querySelector('.sb-cur .sb-folder.drop-into')")) break
        at = await wc.executeJavaScript("(() => { const r = document.querySelector('.sb-cur [data-dnd-row=\\"${folderId}\\"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()")
        wc.sendInputEvent({ type: 'mouseMove', x: Math.round(at.x), y: Math.round(at.y) + (i % 2), button: 'left', modifiers: ['leftButtonDown'] })
      }
      wc.sendInputEvent({ type: 'mouseUp', x: Math.round(at.x), y: Math.round(at.y), button: 'left', clickCount: 1 })
    }`)
    await expect.poll(() => ev<string | null>(`(w, core) => core.model.getTab(${JSON.stringify(loose)}).folderId`)).toBe(folderId)

    // Closed folder reads "UARK (2 pages)"; clicking a page outside any folder stops new pages going in.
    await ev(`(w, core) => { core.model.setFolderCollapsed(${JSON.stringify(folderId)}, true); return 1 }`)
    await expect.poll(() => chrome<string>(`document.querySelector('.sb-cur [data-testid="folder-title"]').textContent`)).toBe('UARK (2 pages)')
    const t = await ev<string>(`(w, core) => core.model.createTab({ url: 'data:text/html,<title>Out</title>y' }).id`)
    expect(await ev<string | null>(`(w, core) => core.model.getTab(${JSON.stringify(t)}).folderId`)).toBeNull()
  } finally {
    await app.close()
  }
})
