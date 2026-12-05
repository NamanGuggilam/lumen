import { describe, expect, it, vi } from 'vitest'
import { PanelHost } from '../../../src/main/panels/panelHost'
import type { PanelDef } from '../../../src/shared/model'
import { clampPanelWidth, nextPanelSize, panelFrameRect, panelSizeOf, smallerPanelSize } from '../../../src/shared/panels'
import { loadSettings } from '../../../src/shared/settings'

const W = 1400
const H = 900
const content = { x: 280, y: 8, width: 1112, height: 884 } // tab sidebar docked left, page card
const base = { side: 'right' as const, window: { width: W, height: H }, inset: 8, miniWidth: 360, content, wideFraction: 0.5, maxFraction: 0.6 }

describe('panel sizes', () => {
  it('Expand cycles Mini → Wide → Full → Mini; Esc steps down', () => {
    expect([nextPanelSize('mini'), nextPanelSize('wide'), nextPanelSize('full')]).toEqual(['wide', 'full', 'mini'])
    expect([smallerPanelSize('full'), smallerPanelSize('wide'), smallerPanelSize('mini')]).toEqual(['wide', 'mini', 'mini'])
  })

  it('Music defaults to Wide, other panels to Mini; a remembered size wins', () => {
    expect(panelSizeOf({ kind: 'music' })).toBe('wide')
    expect(panelSizeOf({ kind: 'web' })).toBe('mini')
    expect(panelSizeOf({ kind: 'music', size: 'mini' })).toBe('mini')
    expect(panelSizeOf({ kind: 'web', size: 'full' })).toBe('full')
  })

  it('drag-resize caps at 60% of the window (was a fixed 520px)', () => {
    expect(clampPanelWidth(5000, W, 0.6)).toBe(840)
    expect(clampPanelWidth(700, W, 0.6)).toBe(700)
    expect(clampPanelWidth(100, W, 0.6)).toBe(280)
  })

  it('Mini: the remembered width at the edge', () => {
    expect(panelFrameRect({ ...base, size: 'mini' })).toEqual({ x: W - 360 - 8, y: 8, width: 360, height: H - 16 })
  })

  it('Wide: about half the window, floating over the page at the edge', () => {
    const r = panelFrameRect({ ...base, size: 'wide' })
    expect(r.width).toBe(700)
    expect(r.x + r.width).toBe(W - 8)
  })

  it('Full: covers the whole page area (not the docked tab sidebar)', () => {
    const r = panelFrameRect({ ...base, size: 'full' })
    expect(r.x).toBe(content.x)
    expect(r.x + r.width).toBe(W - 8)
    const left = panelFrameRect({ ...base, side: 'left', content: { x: 8, y: 8, width: 1112, height: 884 }, size: 'full' })
    expect(left.x).toBe(8)
    expect(left.x + left.width).toBe(8 + 1112)
  })

  it('a too-wide Mini is capped by the window', () => {
    expect(panelFrameRect({ ...base, miniWidth: 2000, size: 'mini' }).width).toBe(840)
  })
})

describe('PanelHost sizes', () => {
  function host(stored: PanelDef[] | null = null) {
    let saved: PanelDef[] | null = stored
    const sizeChanges: string[] = []
    const opened: string[] = []
    let n = 0
    const h = new PanelHost({
      store: { load: () => saved, save: (d) => (saved = d.map((x) => ({ ...x }))) },
      createView: (def) => ({
        view: {} as never,
        webContentsId: 9,
        setBounds: vi.fn(),
        setVisible: vi.fn(),
        loadURL: vi.fn(),
        reload: vi.fn(),
        getURL: () => `${def.url}now-playing`,
        getTitle: () => '',
        target: { url: () => def.url, sendControl: vi.fn(), sendKey: vi.fn() },
        destroy: vi.fn(),
      }),
      createFrame: () => ({ view: {} as never, webContentsId: 1, setBounds: vi.fn(), setVisible: vi.fn(), send: vi.fn(), popupMenu: vi.fn() }),
      getSettings: () => ({ musicServices: ['spotify'], musicCustomUrl: '' }),
      platform: 'darwin',
      uid: () => `p${++n}`,
      onSizeChange: (id, s) => sizeChanges.push(`${id}:${s}`),
      onOpenAsTab: (u) => opened.push(u),
    })
    return { h, saved: () => saved, sizeChanges, opened }
  }

  it('the seeded Music panel opens Wide; setSize is remembered per panel and persisted', () => {
    const { h, saved, sizeChanges } = host()
    expect(h.activeSize()).toBe('wide')
    expect(h.uiState().activeSize).toBe('wide')
    h.setSize('full')
    expect(h.activeSize()).toBe('full')
    expect(saved()![0]!.size).toBe('full')
    expect(sizeChanges).toEqual([`${h.activeId}:full`])
    const notes = h.add('https://notes.example/')!
    h.select(notes.id)
    expect(h.activeSize()).toBe('mini') // a notes panel stays Mini
    h.select(saved()![0]!.id)
    expect(h.activeSize()).toBe('full')
  })

  it('the panel menu has "Open as tab" with the page the panel is on now', () => {
    const { h, opened } = host()
    h.attach({ addChildView: vi.fn() })
    h.select(h.list()[0]!.id) // open the site beside the rail
    h.layout({ frame: { x: 0, y: 0, width: 360, height: 600 }, web: { x: 0, y: 40, width: 360, height: 560 }, visible: true }) // shows → creates the view
    const item = h.contextMenu(h.list()[0]!.id).find((i) => i.label === 'Open as tab')!
    item.run!()
    expect(opened).toEqual(['https://open.spotify.com/now-playing'])
  })

  it('panel:setSize is validated', () => {
    const { h } = host()
    h.handleInvoke('panel:setSize', { size: 'huge' })
    expect(h.activeSize()).toBe('wide')
    h.handleInvoke('panel:setSize', { size: 'mini' })
    expect(h.activeSize()).toBe('mini')
  })
})

describe('settings v7', () => {
  it('moves the old default edge delays to the new defaults, keeps custom values, adds slide durations', () => {
    const old = loadSettings({ version: 6, edges: { revealDelayMs: 120, hideDelayMs: 300 } })
    expect(old.edges).toMatchObject({ revealDelayMs: 40, hideDelayMs: 200, openMs: 220, closeMs: 120 }) // v6, v14 retune, v20 forgiving hide, v21 slower open
    const custom = loadSettings({ version: 6, edges: { revealDelayMs: 200, hideDelayMs: 500 } })
    expect(custom.edges).toMatchObject({ revealDelayMs: 200, hideDelayMs: 500 })
    expect(custom.rightPanel).toMatchObject({ wideFraction: 0.5, maxFraction: 0.6 })
  })
})

describe('previous track', () => {
  it('uses the site shortcut when known, else the preload fallback', async () => {
    const { controlMedia, sitePrevKeys } = await import('../../../src/main/media/nextTrack')
    expect(sitePrevKeys('https://music.youtube.com/watch?v=x', 'darwin')).toEqual([{ keyCode: 'P', modifiers: ['shift'] }])
    expect(sitePrevKeys('https://open.spotify.com/', 'darwin')).toEqual([{ keyCode: 'Left', modifiers: ['meta'] }])
    const sent: string[] = []
    const keys: unknown[] = []
    const target = (url: string) => ({ url: () => url, sendControl: (a: string) => sent.push(a), sendKey: (k: unknown) => keys.push(k) })
    controlMedia(target('https://example.com/song'), 'previous', 'darwin')
    expect(sent).toEqual(['previous'])
    // A site with known player buttons: the preload clicks the site's own button (no key press).
    controlMedia(target('https://open.spotify.com/'), 'previous', 'darwin')
    expect(sent).toEqual(['previous', 'previous'])
    expect(keys).toHaveLength(0)
    // A site with only a documented shortcut: the key press.
    controlMedia(target('https://music.apple.com/'), 'previous', 'darwin')
    expect(keys).toHaveLength(1)
  })
})
