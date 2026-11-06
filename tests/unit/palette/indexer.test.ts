import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { buildPaletteIndex, PaletteIndexer, type IndexerCore } from '../../../src/main/palette/indexer'
import { COMMANDS } from '../../../src/shared/commands'
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from '../../../src/shared/settings'
import { makeModel } from '../model/helpers'

let db: Db
beforeEach(() => { db = openDatabase(':memory:') })
afterEach(() => { db.close(); vi.useRealTimers() })

function setup() {
  const { model, settings } = makeModel()
  model.ensureInbox()
  model.createSpace({ name: 'Research', color: '#aabbcc' })
  const core = { db, model, settings, listeners: new Set<(s: Settings, p: Settings) => void>() } as unknown as IndexerCore & {
    settings: Settings
    listeners: Set<(s: Settings, p: Settings) => void>
  }
  ;(core as { onSettings: IndexerCore['onSettings'] }).onSettings = (l) => { core.listeners.add(l); return () => core.listeners.delete(l) }
  return { model, core }
}

describe('buildPaletteIndex', () => {
  it('collects tabs from all Spaces (incl. Inbox), history, archived and the actions catalogue', () => {
    const { model, core } = setup()
    db.history.recordVisit({ url: 'https://a.com', title: 'A', typed: false, at: 1000 })
    db.spaces.upsert(model.spaces[0]!)
    db.archived.add([{ id: 'x', spaceId: model.spaces[0]!.id, url: 'https://old.com', title: 'Old', archivedAt: 5, reason: 'auto' }])
    const idx = buildPaletteIndex({ model, db, settings: core.settings })
    expect(idx.tabs.length).toBe(model.tabs.length)
    expect(idx.spaces.some((s) => s.kind === 'inbox')).toBe(true)
    expect(idx.history.map((h) => h.url)).toEqual(['https://a.com'])
    expect(idx.archived.map((a) => a.id)).toEqual(['x'])
    expect(idx.engineName).toBe('Google')
    expect(idx.searchTemplate).toContain('google.com/search')
    const keys = idx.actions.map((a) => a.key)
    expect(new Set(keys).size).toBe(keys.length)
    const titles = idx.actions.map((a) => a.title)
    expect(titles).toEqual(expect.arrayContaining(['New Space', 'Toggle dark mode', 'Use light theme', 'Use system theme', 'Open settings', 'New Tab', 'Reload Page']))
    expect(titles.some((t) => t.startsWith('Switch to '))).toBe(model.spaces.length > 1)
    const reload = idx.actions.find((a) => a.key === 'cmd:nav.reload')!
    expect(reload.shortcut).toBe(COMMANDS['nav.reload'].accelerator)
    expect(idx.actions.find((a) => a.title === 'Open settings')!.action).toEqual({ kind: 'command', id: 'settings.open' })
  })

  it('snoozed tabs are not listed as open tabs', () => {
    const { model } = setup()
    const t = model.createTab({ url: 'https://later.example/', activate: false })
    model.snoozeTab(t.id, Date.now() + 60_000)
    const idx = buildPaletteIndex({ model, db, settings: DEFAULT_SETTINGS })
    expect(idx.tabs.some((x) => x.id === t.id)).toBe(false)
    expect(idx.tabs.length).toBe(model.openTabs.length)
  })

  it('engine name follows settings', () => {
    const { model } = setup()
    const s = mergeSettings(DEFAULT_SETTINGS, { search: { engine: 'duckduckgo' } })
    expect(buildPaletteIndex({ model, db, settings: s }).engineName).toBe('DuckDuckGo')
  })
})

describe('PaletteIndexer', () => {
  it('caches, then debounces notifications on model / history / settings changes', () => {
    vi.useFakeTimers()
    const { model, core } = setup()
    const ix = new PaletteIndexer(core, 300)
    const seen: number[] = []
    ix.onChange((i) => seen.push(i.version))
    const first = ix.get()
    expect(ix.get()).toBe(first)

    model.createTab({ url: 'https://new.com' })
    model.createTab({ url: 'https://new2.com' })
    vi.advanceTimersByTime(299)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(2)
    expect(seen).toHaveLength(1)
    expect(ix.get().tabs.some((t) => t.url === 'https://new.com')).toBe(true)

    db.history.recordVisit({ url: 'https://h.com', title: 'H', typed: false, at: 1 })
    expect(ix.get().history).toHaveLength(0) // cached until marked dirty
    ix.markHistoryDirty()
    vi.advanceTimersByTime(301)
    expect(seen).toHaveLength(2)
    expect(ix.get().history.map((h) => h.url)).toEqual(['https://h.com'])

    for (const l of core.listeners) l(core.settings, core.settings)
    vi.advanceTimersByTime(301)
    expect(seen).toHaveLength(3)
    ix.dispose()
    model.createTab({ url: 'https://after.com' })
    vi.advanceTimersByTime(1000)
    expect(seen).toHaveLength(3)
  })
})
