import { describe, expect, it, vi } from 'vitest'
import type { PanelDef } from '../../../src/shared/model'
import { PanelHost, type FrameHandle, type PanelViewHandle, type PanelViewCallbacks } from '../../../src/main/panels/panelHost'
import type { PanelUiState } from '../../../src/shared/panels'

const rect = (x = 0, y = 0, width = 360, height = 600) => ({ x, y, width, height })

type Svc = 'spotify' | 'youtube-music' | 'apple-music' | 'soundcloud' | 'custom'
function setup(opts: { stored?: PanelDef[] | null; preset?: Svc; services?: Svc[]; custom?: string; railOnly?: boolean } = {}) {
  let stored: PanelDef[] | null = opts.stored ?? null
  const settings: { musicServices: Svc[]; musicCustomUrl: string } = { musicServices: opts.services ?? [opts.preset ?? 'spotify'], musicCustomUrl: opts.custom ?? '' }
  const views: Array<PanelViewHandle & { cb: PanelViewCallbacks; visible: boolean; destroyed: boolean; loaded: string[]; reloads: boolean[] }> = []
  const states: PanelUiState[] = []
  const frame = {
    view: {} as never,
    webContentsId: 1,
    setBounds: vi.fn(),
    setVisible: vi.fn(),
    send: vi.fn((s: PanelUiState) => states.push(s)),
    popupMenu: vi.fn(),
  } satisfies FrameHandle
  let n = 0
  const parent = { addChildView: vi.fn() }
  const control = vi.fn()
  const holds: Array<[string, boolean]> = []
  const host = new PanelHost({
    store: { load: () => stored, save: (d) => (stored = d.map((x) => ({ ...x }))) },
    createView: (def, cb) => {
      const v = {
        view: {} as never,
        webContentsId: 100 + views.length,
        cb,
        visible: false,
        destroyed: false,
        loaded: [] as string[],
        setBounds: vi.fn(),
        setVisible(b: boolean) {
          v.visible = b
        },
        loadURL(u: string) {
          v.loaded.push(u)
        },
        reloads: [] as boolean[],
        reload(hard?: boolean) {
          v.reloads.push(!!hard)
        },
        getURL: () => def.url,
        getTitle: () => '',
        target: { url: () => def.url, sendControl: control, sendKey: vi.fn() },
        destroy() {
          v.destroyed = true
        },
      }
      views.push(v)
      return v
    },
    createFrame: () => frame,
    getSettings: () => settings,
    setMusicServices: (l: Svc[]) => {
      settings.musicServices = l
    },
    platform: 'darwin',
    uid: () => `id${++n}`,
    getNowPlaying: () => null,
    onHold: (reason, on) => holds.push([reason, on]),
  })
  host.attach(parent, 3)
  // Most tests are about an open site; `railOnly` starts as a hover does, with the icon rail alone.
  if (!opts.railOnly && host.activeId) host.select(host.activeId)
  return { host, views, frame, parent, settings, states, control, holds, saved: () => stored }
}

describe('PanelHost', () => {
  it('seeds a Music panel (spotify by default) and persists it', () => {
    const { host, saved } = setup()
    expect(host.list()).toHaveLength(1)
    expect(host.list()[0]).toMatchObject({ kind: 'music', title: 'Spotify', url: 'https://open.spotify.com/' })
    expect(saved()).toHaveLength(1)
    expect(host.activeId).toBe(host.list()[0]!.id)
  })

  it('does not reseed when the stored list is empty (Music was removed on purpose), and clears the service list', () => {
    const { host, settings } = setup({ stored: [] })
    expect(host.list()).toEqual([])
    expect(host.activeId).toBeNull()
    expect(settings.musicServices).toEqual([])
  })

  it('an old single Music panel (no service) is kept and assigned the chosen service', () => {
    const stored: PanelDef[] = [{ id: 'm', title: 'Music', url: 'https://open.spotify.com/', order: 0, kind: 'music', size: 'full' }]
    const { host } = setup({ stored, services: ['youtube-music', 'spotify'] })
    expect(host.list().map((d) => [d.id, d.service, d.size])).toEqual([['m', 'youtube-music', 'full'], [expect.any(String), 'spotify', undefined]])
  })

  it('the rail: a reveal shows icons only; picking one opens the site, picking it again closes it', () => {
    const { host, views, frame } = setup({ railOnly: true })
    const opens: boolean[] = []
    ;(host as unknown as { o: { onOpenChange: (o: boolean) => void } }).o.onOpenChange = (o) => opens.push(o)
    const music = host.list()[0]!.id
    host.layout({ frame: rect(), web: rect(), visible: true })
    expect(host.isOpen).toBe(false)
    expect(host.uiState().open).toBe(false)
    expect(views).toHaveLength(0) // hovering the edge loads nothing
    expect(frame.setVisible).toHaveBeenLastCalledWith(true)
    host.handleInvoke('panel:select', { id: music })
    expect(host.isOpen).toBe(true)
    expect(views).toHaveLength(1)
    expect(views[0]!.visible).toBe(true)
    host.handleInvoke('panel:select', { id: music }) // the same icon again
    expect(host.isOpen).toBe(false)
    expect(views[0]!.visible).toBe(false)
    expect(views[0]!.destroyed).toBe(false) // the page (and its music) keeps running
    expect(opens).toEqual([true, false])
    // Another site's icon opens that site; panel:close goes back to the rail.
    const other = host.add('https://a.test')!.id
    host.handleInvoke('panel:select', { id: music })
    host.handleInvoke('panel:select', { id: other })
    expect(host.isOpen).toBe(true)
    expect(host.activeId).toBe(other)
    host.handleInvoke('panel:close', undefined)
    expect(host.isOpen).toBe(false)
    // Hidden: closed quietly (no layout callback), so the next reveal is the rail alone.
    host.handleInvoke('panel:select', { id: music })
    opens.length = 0
    host.close(true)
    expect(opens).toEqual([])
    expect(host.isOpen).toBe(false)
  })

  it('the rail: Add opens the form in the panel; cancelling it from the bare rail returns to the rail', () => {
    const { host } = setup({ railOnly: true })
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    expect(host.isOpen).toBe(true)
    host.handleInvoke('panel:closeForm', undefined)
    expect(host.isOpen).toBe(false)
    // With a site open, cancelling the form goes back to that site.
    host.handleInvoke('panel:select', { id: host.list()[0]!.id })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    host.handleInvoke('panel:closeForm', undefined)
    expect(host.isOpen).toBe(true)
    // Adding a site from the bare rail opens it.
    host.close()
    host.handleInvoke('panel:openForm', { kind: 'add' })
    host.handleInvoke('panel:add', { url: 'https://new.test' })
    expect(host.isOpen).toBe(true)
    expect(host.uiState().form).toBeNull()
  })

  it('the rail: an unread count in a site title becomes a badge, and goes when the count does', () => {
    const { host, views } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    const music = host.list()[0]!.id
    views[0]!.cb.onTitle('(3) Inbox')
    expect(host.uiState().badges).toEqual({ [music]: 3 })
    views[0]!.cb.onTitle('Inbox')
    expect(host.uiState().badges).toEqual({})
  })

  it('a paused panel site stays in the rail as paused until its panel is removed', () => {
    const { host } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    const music = host.list()[0]!.id
    host.setNowPlaying({ source: { kind: 'panel', id: music }, title: 'Song', playbackState: 'playing' })
    host.setNowPlaying(null) // the page stopped reporting (paused, no Media Session)
    expect(host.uiState().nowPlaying).toMatchObject({ title: 'Song', playbackState: 'paused' })
    host.remove(music)
    expect(host.uiState().nowPlaying).toBeNull()
  })

  it('the History tool: listed only when history is provided, read only while it shows, filtered by its search box', () => {
    const { host } = setup()
    expect(host.uiState().panels.some((d) => d.kind === 'history')).toBe(false)
    const asked: string[] = []
    const opened: string[] = []
    const o = (host as unknown as { o: { getHistory?: (q: string) => unknown[]; onHistoryOpen?: (u: string) => void } }).o
    o.getHistory = (q) => {
      asked.push(q)
      return [{ url: 'https://a.test/', title: q ? 'match' : 'recent', lastVisitAt: 1 }]
    }
    o.onHistoryOpen = (u) => opened.push(u)
    expect(host.uiState().panels.at(-1)).toMatchObject({ id: 'lumen:history', kind: 'history', title: 'History' })
    expect(asked).toEqual([]) // not showing: no query
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.handleInvoke('panel:select', { id: 'lumen:history' })
    expect(host.uiState().history).toEqual([{ url: 'https://a.test/', title: 'recent', lastVisitAt: 1 }])
    host.handleInvoke('panel:historyQuery', { query: 'kerr' })
    expect(host.uiState()).toMatchObject({ historyQuery: 'kerr', history: [{ title: 'match' }] })
    host.handleInvoke('panel:historyOpen', { url: 'https://a.test/' })
    expect(opened).toEqual(['https://a.test/'])
  })

  it('header navigation: back, forward, and home to the site address', () => {
    const { host, views } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    const v = views[0]!
    const went: string[] = []
    v.back = () => void went.push('back')
    v.forward = () => void went.push('forward')
    host.handleInvoke('panel:nav', { action: 'back' })
    host.handleInvoke('panel:nav', { action: 'forward' })
    expect(went).toEqual(['back', 'forward'])
    const before = v.loaded.length
    host.handleInvoke('panel:nav', { action: 'home' })
    expect(v.loaded.slice(before)).toEqual(['https://open.spotify.com/'])
  })

  it('creates views lazily on first show, never before', () => {
    const { host, views } = setup()
    expect(views).toHaveLength(0)
    host.layout({ frame: rect(), web: rect(0, 40, 360, 560), visible: false })
    expect(views).toHaveLength(0)
    host.layout({ frame: rect(), web: rect(0, 40, 360, 560), visible: true })
    expect(views).toHaveLength(1)
    expect(views[0]!.loaded).toEqual(['https://open.spotify.com/'])
    expect(views[0]!.visible).toBe(true)
  })

  it('hiding keeps views alive (music keeps playing)', () => {
    const { host, views } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.layout({ frame: rect(), web: rect(), visible: false })
    expect(views[0]!.visible).toBe(false)
    expect(views[0]!.destroyed).toBe(false)
    host.setVisible(true)
    expect(views).toHaveLength(1)
    expect(views[0]!.visible).toBe(true)
  })

  it('add: normalizes URL, titles by host, activates, persists; rejects non-http', () => {
    const { host, saved } = setup()
    expect(host.add('javascript:alert(1)')).toBeNull()
    expect(host.add('file:///etc/passwd')).toBeNull()
    const d = host.add('www.example.com/path')!
    expect(d).toMatchObject({ url: 'https://www.example.com/path', title: 'example.com', kind: 'web' })
    expect(host.activeId).toBe(d.id)
    expect(saved()).toHaveLength(2)
    expect(host.add('https://a.test', '  Custom ')!.title).toBe('Custom')
  })

  it('auto title follows the page once; renamed titles stick', () => {
    const { host, views } = setup()
    const d = host.add('https://a.test')!
    host.layout({ frame: rect(), web: rect(), visible: true })
    const v = views.at(-1)!
    v.cb.onTitle('Page A')
    expect(host.list().find((x) => x.id === d.id)!.title).toBe('Page A')
    host.rename(d.id, 'Mine')
    v.cb.onTitle('Page A again')
    expect(host.list().find((x) => x.id === d.id)!.title).toBe('Mine')
    v.cb.onFavicon('https://a.test/f.ico')
    expect(host.list().find((x) => x.id === d.id)!.faviconUrl).toBe('https://a.test/f.ico')
  })

  it('rename ignores blank titles', () => {
    const { host } = setup()
    const id = host.list()[0]!.id
    host.rename(id, '   ')
    expect(host.list()[0]!.title).toBe('Spotify')
  })

  it('remove destroys the view, moves selection, and Music can be re-added', () => {
    const { host, views } = setup()
    const music = host.list()[0]!
    const a = host.add('https://a.test')!
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.select(music.id)
    host.remove(music.id)
    expect(views.find((v) => v.getURL() === music.url)!.destroyed).toBe(true)
    expect(host.list().map((d) => d.id)).toEqual([a.id])
    expect(host.activeId).toBe(a.id)
    expect(host.uiState().canAddMusic).toBe(true)
    const back = host.addMusic()
    expect(back.kind).toBe('music')
    expect(host.addMusic().id).toBe(back.id) // idempotent
    expect(host.uiState().canAddMusic).toBe(false)
  })

  it('Undo after remove puts the site back where it was, selected (music turns its service back on)', () => {
    const { host, settings } = setup()
    const music = host.list()[0]!
    const a = host.add('https://news.test', 'News')!
    const b = host.add('https://b.test')!
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.remove(a.id)
    expect(host.list().map((d) => d.id)).toEqual([music.id, b.id])
    host.restore(a.id)
    expect(host.list().map((d) => d.id)).toEqual([music.id, a.id, b.id])
    expect(host.activeId).toBe(a.id)
    host.restore(a.id) // already back: no duplicate
    expect(host.list()).toHaveLength(3)
    host.remove(music.id)
    expect(settings.musicServices).toEqual([])
    host.restore(music.id)
    expect(settings.musicServices).toEqual(['spotify'])
    host.restore('never-removed') // unknown: ignored
    expect(host.list()).toHaveLength(3)
  })

  it('removing the last panel leaves no active panel', () => {
    const { host } = setup()
    host.remove(host.list()[0]!.id)
    expect(host.activeId).toBeNull()
    expect(host.list()).toEqual([])
  })

  it('reorder / move renumber and persist; unknown ids ignored, omitted ids kept', () => {
    const { host, saved } = setup()
    const m = host.list()[0]!.id
    const a = host.add('https://a.test')!.id
    const b = host.add('https://b.test')!.id
    host.reorder([b, 'ghost', m])
    expect(host.list().map((d) => d.id)).toEqual([b, m, a])
    expect(host.list().map((d) => d.order)).toEqual([0, 1, 2])
    expect(saved()!.map((d) => d.id)).toEqual([b, m, a])
    host.move(a, -1)
    expect(host.list().map((d) => d.id)).toEqual([b, a, m])
    host.move(b, -1) // already first
    expect(host.list()[0]!.id).toBe(b)
  })

  it('persisted panels round-trip', () => {
    const first = setup()
    first.host.add('https://a.test', 'A')
    const second = setup({ stored: first.saved() })
    expect(second.host.list().map((d) => d.title)).toEqual(['Spotify', 'A'])
  })

  it('switching panels shows only the active view', () => {
    const { host, views } = setup()
    const music = host.list()[0]!.id
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.add('https://a.test')
    expect(views).toHaveLength(2)
    expect(views.map((v) => v.visible)).toEqual([false, true])
    host.select(music)
    expect(views.map((v) => v.visible)).toEqual([true, false])
  })

  it('switching service swaps the Music panel; a new custom URL navigates the custom panel in place', () => {
    const { host, views, settings, saved } = setup()
    settings.musicServices = ['youtube-music']
    host.syncSettings() // before any view exists
    expect(host.list().map((d) => [d.service, d.title, d.url])).toEqual([['youtube-music', 'YouTube Music', 'https://music.youtube.com/']])
    expect(saved()![0]!.url).toBe('https://music.youtube.com/')
    settings.musicServices = ['custom']
    settings.musicCustomUrl = 'radio.example.org'
    host.syncSettings()
    host.layout({ frame: rect(), web: rect(), visible: true })
    const custom = views.at(-1)!
    expect(custom.loaded).toEqual(['https://radio.example.org/'])
    expect(host.list()[0]!.title).toBe('radio.example.org')
    settings.musicCustomUrl = 'other.example.org'
    host.syncSettings()
    expect(custom.loaded.at(-1)).toBe('https://other.example.org/')
    host.syncSettings() // unchanged: no extra navigation
    expect(custom.loaded).toHaveLength(2)
  })

  it('several music services: one panel each, in order, with their own size; deselecting removes that panel only', () => {
    const { host, views, settings } = setup({ services: ['spotify', 'youtube-music'] })
    expect(host.list().map((d) => d.title)).toEqual(['Spotify', 'YouTube Music'])
    host.add('https://a.test')
    host.setSize('full', host.list()[1]!.id)
    settings.musicServices = ['spotify', 'youtube-music', 'soundcloud']
    host.syncSettings()
    expect(host.list().map((d) => d.title)).toEqual(['Spotify', 'YouTube Music', 'SoundCloud', 'a.test'])
    expect(host.list()[1]!.size).toBe('full') // kept
    host.select(host.list()[0]!.id) // Spotify gets a live view
    host.layout({ frame: rect(), web: rect(), visible: true })
    const spotifyView = views.find((v) => !v.destroyed)!
    const keptIds = host.list().slice(1, 3).map((d) => d.id)
    settings.musicServices = ['youtube-music', 'soundcloud']
    host.syncSettings()
    expect(host.list().map((d) => d.title)).toEqual(['YouTube Music', 'SoundCloud', 'a.test'])
    expect(host.list().slice(0, 2).map((d) => d.id)).toEqual(keptIds) // same panels, not recreated
    expect(spotifyView.destroyed).toBe(true)
  })

  it('removing a music panel from the strip turns that service off; Add Music brings the services back', () => {
    const { host, settings } = setup({ services: ['spotify', 'youtube-music'] })
    host.remove(host.list()[0]!.id)
    expect(settings.musicServices).toEqual(['youtube-music'])
    host.remove(host.list()[0]!.id)
    expect(settings.musicServices).toEqual([])
    expect(host.uiState().canAddMusic).toBe(true)
    host.addMusic()
    expect(settings.musicServices).toEqual(['spotify'])
    expect(host.list().map((d) => d.title)).toEqual(['Spotify'])
    expect(host.uiState().canAddMusic).toBe(false)
  })

  it('stored Music url is corrected to the current preset on load', () => {
    const stored: PanelDef[] = [{ id: 'x', title: 'Music', url: 'https://old/', order: 0, kind: 'music' }]
    const { host } = setup({ stored, preset: 'youtube-music' })
    expect(host.list()[0]!.url).toBe('https://music.youtube.com/')
  })

  it('open form hides the web view; closing restores it', () => {
    const { host, views } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    expect(views[0]!.visible).toBe(false)
    expect(host.uiState().form).toEqual({ kind: 'add' })
    host.handleInvoke('panel:closeForm', undefined)
    expect(views[0]!.visible).toBe(true)
  })

  it('picking a site while the add form is open leaves the form and shows the site', () => {
    const { host, views, holds } = setup({ services: ['spotify', 'youtube-music'] })
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    expect(holds).toEqual([['form', true]])
    const other = host.list()[1]!.id
    host.handleInvoke('panel:select', { id: other })
    expect(host.uiState().form).toBeNull()
    expect(host.activeId).toBe(other)
    expect(views.at(-1)!.visible).toBe(true)
    expect(holds).toEqual([['form', true], ['form', false]])
  })

  it('the form and the right-click menu hold the floating panel open until they close', () => {
    const { host, frame, holds } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    host.closeForm()
    host.closeForm() // already closed: no second release
    expect(holds).toEqual([['form', true], ['form', false]])
    host.handleInvoke('panel:contextMenu', { id: host.list()[0]!.id })
    expect(holds.at(-1)).toEqual(['menu', true])
    const onClose = frame.popupMenu.mock.calls[0]![1] as () => void
    onClose()
    expect(holds.at(-1)).toEqual(['menu', false])
  })

  it('shown() names the views that should be on screen; heal() re-asserts them', () => {
    const { host, views, frame } = setup()
    expect(host.shown().visible).toBe(false)
    host.layout({ frame: rect(), web: rect(), visible: true })
    expect(host.shown()).toMatchObject({ visible: true, frame, page: views[0] })
    host.handleInvoke('panel:openForm', { kind: 'add' })
    expect(host.shown().page).toBeNull() // the form covers the page area
    host.closeForm()
    views[0]!.visible = false // the native view lost its visibility behind our back
    host.heal()
    expect(views[0]!.visible).toBe(true)
    host.layoutPill({ frame: rect(), visible: true })
    expect(host.shown().visible).toBe(false)
  })

  it('pill mode hides web views but destroys nothing, and pushes state to the frame', () => {
    const { host, views, frame, states } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.layoutPill({ frame: rect(900, 500, 280, 48), visible: true })
    expect(views[0]!.visible).toBe(false)
    expect(views[0]!.destroyed).toBe(false)
    expect(frame.setBounds).toHaveBeenLastCalledWith(rect(900, 500, 280, 48))
    expect(states.at(-1)!.mode).toBe('pill')
  })

  it('attach adds frame at the index and web views above it', () => {
    const { host, parent } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    expect(parent.addChildView.mock.calls.map((c) => c[1])).toEqual([3, 4])
    void host
  })

  it('invoke payloads are validated; junk is ignored', () => {
    const { host } = setup()
    host.handleInvoke('panel:remove', { nope: 1 })
    host.handleInvoke('panel:add', { url: 5 })
    expect(host.list()).toHaveLength(1)
    host.handleInvoke('panel:add', { url: 'b.test', title: 'B' })
    expect(host.list()).toHaveLength(2)
  })

  it('pill actions: toggle/next control a panel source; reveal selects it', () => {
    const { host, control } = setup()
    const music = host.list()[0]!.id
    host.layout({ frame: rect(), web: rect(), visible: true })
    host.setNowPlaying({ source: { kind: 'panel', id: music }, title: 't', playbackState: 'playing' })
    // getNowPlaying returned null in setup, so host falls back to its own copy
    host.handleInvoke('panel:pill', { action: 'toggle' })
    expect(control).toHaveBeenLastCalledWith('pause')
    host.setNowPlaying({ source: { kind: 'panel', id: music }, title: 't', playbackState: 'paused' })
    host.handleInvoke('panel:pill', { action: 'toggle' })
    expect(control).toHaveBeenLastCalledWith('play')
    host.handleInvoke('panel:pill', { action: 'next' })
    // Spotify is driven through its own player buttons: next also goes to the page's preload.
    expect(control).toHaveBeenLastCalledWith('next')
    expect(control).toHaveBeenCalledTimes(3)
  })

  it('maps webContents ids back to panels', () => {
    const { host, views } = setup()
    host.layout({ frame: rect(), web: rect(), visible: true })
    expect(host.panelIdForWebContents(views[0]!.webContentsId)).toBe(host.list()[0]!.id)
    expect(host.panelIdForWebContents(9999)).toBeNull()
  })

  it('context menu: ends disable move items', () => {
    const { host } = setup()
    const a = host.add('https://a.test')!.id
    const first = host.contextMenu(host.list()[0]!.id)
    expect(first.find((i) => i.label === 'Move up')!.enabled).toBe(false)
    const last = host.contextMenu(a)
    expect(last.find((i) => i.label === 'Move down')!.enabled).toBe(false)
    last.find((i) => i.label === 'Rename')!.run!()
    expect(host.uiState().form).toEqual({ kind: 'rename', id: a })
  })

  it('reload: the active page by default, a given panel via the menu or IPC; nothing before the page exists', () => {
    const { host, views } = setup()
    const music = host.list()[0]!.id
    expect(host.contextMenu(music).some((i) => i.label === 'Reload')).toBe(false) // no page yet
    expect(host.reload()).toBe(false)
    host.layout({ frame: rect(), web: rect(), visible: true })
    expect(host.reload()).toBe(true)
    expect(views[0]!.reloads).toEqual([false])
    host.reload(music, true)
    expect(views[0]!.reloads).toEqual([false, true])
    host.contextMenu(music).find((i) => i.label === 'Reload')!.run!()
    host.handleInvoke('panel:reload', { id: music })
    expect(views[0]!.reloads).toEqual([false, true, false, false])
    expect(host.reload('nope')).toBe(false)
  })
})
