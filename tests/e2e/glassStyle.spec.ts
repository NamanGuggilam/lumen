/** Window style "Liquid Glass": the style reaches every view, the pieces are clear capsules, and it can be left again. */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { freshUserData, launchLumen } from './helpers/launch'

test('Liquid Glass: the window is see-through, tabs are clear capsules with a rim, the active tab floats; other styles are untouched', async () => {
  const page = (t: string) => `data:text/html,${encodeURIComponent(`<title>${t}</title><body style="font:16px system-ui;margin:40px">${t}</body>`)}`
  const app = await launchLumen({ userData: freshUserData('lumen-glass-'), startUrl: page('Home') })
  try {
    const ev = <T>(src: string, arg?: unknown) =>
      app.evaluate((_e, x) => {
        const L = (globalThis as any).__lumen
        return new Function('w', 'core', 'arg', `return (${x.src})(w, core, arg)`)(L.focused(), L.core, x.arg)
      }, { src, arg }) as Promise<T>
    const chrome = <T>(js: string) => ev<T>(`(w, core, js) => w.chrome.webContents.executeJavaScript(js)`, js)
    await expect.poll(() => ev<string>('w => w.activeLive()?.wc.getTitle() ?? ""'), { timeout: 15_000 }).toBe('Home')
    const home = await ev<string>('(w, core) => core.model.activeTabId')
    for (const t of ['Kerr-Newman orbits', 'Lecture notes', 'Calendar']) await ev(`(w, core, u) => core.model.createTab({ url: u, activate: false, intoFolder: false }).id`, page(t))
    const look = () =>
      chrome<{ style: string; windowAlpha: number; radius: number; cardH: number; tabH: number; activeShadow: string; flare: string; foot: number; cardTop: number }>(`(() => {
        const cs = (el) => getComputedStyle(el)
        const active = document.querySelector('.ts-tab.active'), other = document.querySelector('.ts-tab:not(.active):not(.locked)')
        const bg = cs(document.querySelector('.window-glass')).backgroundColor.match(/[\\d.]+/g).map(Number)
        return { style: document.documentElement.dataset.style, windowAlpha: bg.length > 3 ? bg[3] : 1, radius: parseFloat(cs(other).borderTopLeftRadius), cardH: 0, tabH: Math.round(active.getBoundingClientRect().height), activeShadow: cs(active).boxShadow, flare: cs(active.querySelector('.ts-flare')).display, foot: Math.round(active.getBoundingClientRect().bottom), cardTop: Math.round(document.querySelector('.page-card').getBoundingClientRect().top) }
      })()`)
    // A fresh profile starts on Classic: the active tab is joined to the page card and the window is nearly solid.
    await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
    const classic = await look()
    expect(classic.style).toBe('classic')
    expect(classic.foot).toBe(classic.cardTop + 1)
    expect(classic.flare).toBe('block')
    expect(classic.windowAlpha).toBeGreaterThan(0.8)

    await ev(`(w, core) => { core.setSettings({ appearance: { style: 'glass' } }); return 1 }`)
    await expect.poll(async () => (await look()).style).toBe('glass')
    await expect.poll(() => chrome<number>(`document.querySelector('[data-testid="tab-strip"]').getAnimations({ subtree: true }).length`)).toBe(0)
    const glass = await look()
    // Far more see-through; tabs are capsules; the active tab floats above the card with a rim (inset highlights).
    expect(glass.windowAlpha).toBeLessThan(0.6)
    expect(glass.radius).toBeGreaterThan(classic.radius)
    expect(glass.foot).toBeLessThan(glass.cardTop)
    expect(glass.flare).toBe('none')
    expect(glass.activeShadow).toContain('inset')
    // Neutral glass: with a loud Space colour, none of it is in the window, the active row, the rail or a chip
    // (only white sheen and neutral fills), and nothing draws a coloured ring round the page card.
    await ev(`(w, core) => { core.model.updateSpace(core.model.activeSpaceId, { color: '#00ff00' }); if (w.edgeView('left').mode !== 'pinned') { w.run('sidebar.toggle'); w.run('sidebar.toggle') } return 1 }`)
    await expect.poll(() => chrome<boolean>(`!!document.querySelector('.dock .sb-row.active') && !!document.querySelector('.dock .sb-rail-btn.active')`), { timeout: 10_000 }).toBe(true)
    for (const theme of ['dark', 'light']) {
      await ev(`(w, core, t) => { core.setSettings({ appearance: { theme: t } }); return 1 }`, theme)
      await expect.poll(() => chrome<string>(`document.documentElement.dataset.theme`)).toBe(theme)
      await expect.poll(() => chrome<number>(`document.getAnimations().length`)).toBe(0) // the theme change has faded through
      const paints = await chrome<string[]>(`['.window-glass', '.dock .sb-row.active', '.dock .sb-rail-btn.active', '.page-card', '.ts-tab.active', '.dock .sb-root'].map((sel) => { const c = getComputedStyle(document.querySelector(sel)); const b = getComputedStyle(document.querySelector(sel), '::before'); return [c.backgroundImage, c.backgroundColor, c.boxShadow, c.borderTopColor, c.outlineColor, b.backgroundImage].join(' | ') })`)
      for (const p of paints) {
        // Every colour in it is a grey (r = g = b, give or take the warm neutral's few points): never the green.
        for (const m of p.matchAll(/rgba?\((\d+), (\d+), (\d+)/g)) expect(Math.max(+m[1]!, +m[2]!, +m[3]!) - Math.min(+m[1]!, +m[2]!, +m[3]!), p).toBeLessThan(24)
        for (const m of p.matchAll(/oklab\(([\d.-]+) ([\d.e-]+) ([\d.e-]+)/g)) expect(Math.abs(+m[2]!) + Math.abs(+m[3]!), p).toBeLessThan(0.03) // a and b near 0: a grey
        for (const m of p.matchAll(/color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/g)) expect(Math.max(+m[1]!, +m[2]!, +m[3]!) - Math.min(+m[1]!, +m[2]!, +m[3]!), p).toBeLessThan(0.1)
        expect(p).not.toMatch(/color-mix/)
      }
    }
    // The card and main's page rectangle did not move.
    expect((await look()).cardTop).toBe(classic.cardTop)
    // The same style reaches the overlay view (command bar, toasts) and Lumen's own pages.
    expect(await ev<string>(`(w) => w.overlay.webContents.executeJavaScript('document.documentElement.dataset.style')`)).toBe('glass')

    if (process.env.LUMEN_SHOT) {
      // A fuller window for the pictures: the sidebar docked, a tab group, a selected tab.
      await ev(`(w, core) => { core.setSettings({ tabs: { layout: 'vertical' } }); const ids = core.model.openTabs.filter((t) => !t.pinned).slice(-2).map((t) => t.id); core.model.createFolder({ name: 'Research', tabIds: ids, group: true, color: '#7a8fb5' }); return 1 }`)
      await new Promise((r) => setTimeout(r, 1200))
      // A real screen capture (the system blur behind the window is not part of the page, so capturePage cannot show it).
      for (const theme of ['light', 'dark']) {
        await ev(`(w, core, t) => { core.setSettings({ appearance: { theme: t } }); return 1 }`, theme)
        await app.evaluate(({ app }) => app.focus({ steal: true }))
        await ev(`(w) => { w.win.show(); w.win.moveTop?.(); return 1 }`)
        await new Promise((r) => setTimeout(r, 900))
        // Just this window (other windows may be in front of it), with the system material it sits on.
        const id = (await ev<string>('w => w.win.getMediaSourceId()')).split(':')[1]!
        execFileSync('screencapture', ['-x', '-o', '-l', id, `${process.env.LUMEN_SHOT}-${theme}.png`])
        await ev(`(w) => { w.run('tab.new'); return 1 }`) // the command bar
        await new Promise((r) => setTimeout(r, 900))
        execFileSync('screencapture', ['-x', '-o', '-l', id, `${process.env.LUMEN_SHOT}-${theme}-bar.png`])
        await ev(`(w) => { w.closeOverlay(); return 1 }`)
        await new Promise((r) => setTimeout(r, 400))
        await ev(`(w) => { w.run('settings.open'); return 1 }`) // Lumen's own page, as glass
        await new Promise((r) => setTimeout(r, 1500))
        execFileSync('screencapture', ['-x', '-o', '-l', id, `${process.env.LUMEN_SHOT}-${theme}-settings.png`])
        await ev(`(w, core, id) => { core.model.activateTab(id); return 1 }`, home)
        await new Promise((r) => setTimeout(r, 400))
      }
    }

    // The Window Style command steps Classic → Nebula → Liquid Glass → Classic.
    await ev(`(w) => { w.run('appearance.toggleStyle'); return 1 }`)
    await expect.poll(async () => (await look()).style).toBe('classic')
    await ev(`(w) => { w.run('appearance.toggleStyle'); return 1 }`)
    await expect.poll(async () => (await look()).style).toBe('nebula')
    await ev(`(w) => { w.run('appearance.toggleStyle'); return 1 }`)
    await expect.poll(async () => (await look()).style).toBe('glass')
  } finally {
    await app.close()
  }
})
