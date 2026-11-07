import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/settings'
import type { PanelDef, Space } from '../../../shared/model'
import type { Profile } from '../../../shared/profiles'
import { IconClose, IconSearch, IconUndo } from '../icons'
import { useUi } from '../stores/ui'
import { useTheme } from '../theme'
import { SectionBlock } from './blocks'
import { EntryControl, resetSetting } from './EntryControl'
import { isDefault } from './patch'
import { ALL_ENTRIES, CATEGORIES, type CategoryId, type Entry } from './registry'
import { searchEntries } from './search'

interface Ctx {
  settings: Settings
  platform: string
  spaces: Space[]
  panels: PanelDef[]
  profiles: Profile[]
}

const WIDE = new Set(['accent', 'list', 'css', 'folder', 'section'])

function Row({ entry, ctx }: { entry: Entry; ctx: Ctx }) {
  const c = entry.control
  if (c.kind === 'section')
    return (
      <div className="st-row st-row-stack">
        <div className="st-row-text">
          <div className="st-label">{entry.label}</div>
          <div className="st-desc">{entry.description}</div>
        </div>
        <SectionBlock section={c.section} settings={ctx.settings} spaces={ctx.spaces} panels={ctx.panels} profiles={ctx.profiles} />
      </div>
    )
  const differs = !isDefault(ctx.settings, DEFAULT_SETTINGS, entry.id)
  const stack = WIDE.has(c.kind) && c.kind !== 'folder'
  return (
    <div className={`st-row${stack ? ' st-row-stack' : ''}`}>
      <div className="st-row-text">
        <div className="st-label">
          {entry.label}
          {differs && (
            <button type="button" className="st-reset" aria-label={`Reset ${entry.label} to default`} title="Reset to default" onClick={() => resetSetting(entry.id)}>
              <IconUndo />
            </button>
          )}
        </div>
        <div className="st-desc">{entry.description}</div>
      </div>
      <div className="st-row-control">
        <EntryControl entry={entry} settings={ctx.settings} platform={ctx.platform} />
      </div>
    </div>
  )
}

function visible(entries: readonly Entry[], settings: Settings, platform: string): Entry[] {
  return entries.filter((e) => (!e.visibleIf || e.visibleIf(settings)) && (!e.platforms || e.platforms.includes(platform)))
}

/** Blocks that lead their category (the theme preview heads Appearance). */
const LEADING: Partial<Record<CategoryId, string>> = { shortcuts: 'section.shortcutsReset', appearance: 'section.theme' }

function orderFor(category: CategoryId, entries: Entry[]): Entry[] {
  const lead = LEADING[category]
  if (!lead) return entries
  return [...entries.filter((e) => e.id === lead), ...entries.filter((e) => e.id !== lead)]
}

function categoryFromHash(): CategoryId {
  const id = window.location.hash.replace(/^#/, '')
  return CATEGORIES.find((c) => c.id === id)?.id ?? 'general'
}

export function SettingsApp() {
  const state = useUi((s) => s.state)
  useTheme()
  const [category, setCategory] = useState<CategoryId>(categoryFromHash)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({})
  const platform = window.browserAPI.platform

  // lumen://settings#privacy: other parts of the app deep-link to a category.
  useEffect(() => {
    const onHash = () => setCategory(categoryFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.title = 'Settings'
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((platform === 'darwin' ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [platform])

  const settings = state?.settings
  const searching = query.trim().length > 0
  const groups = useMemo(() => {
    if (!settings) return []
    const vis = visible(ALL_ENTRIES, settings, platform)
    if (searching) return searchEntries(vis, query)
    return CATEGORIES.filter((c) => c.id === category).map((c) => ({ category: c.id, entries: orderFor(c.id, vis.filter((e) => e.category === c.id)) }))
  }, [settings, query, searching, category])

  if (!state || !settings) return null
  const ctx: Ctx = { settings, platform, spaces: state.spaces, panels: state.panels, profiles: state.profiles ?? [] }

  const go = (id: CategoryId) => {
    setQuery('')
    setCategory(id)
  }
  const onNavKey = (e: KeyboardEvent) => {
    const i = CATEGORIES.findIndex((c) => c.id === category)
    let n = i
    if (e.key === 'ArrowDown') n = (i + 1) % CATEGORIES.length
    else if (e.key === 'ArrowUp') n = (i - 1 + CATEGORIES.length) % CATEGORIES.length
    else if (e.key === 'Home') n = 0
    else if (e.key === 'End') n = CATEGORIES.length - 1
    else return
    e.preventDefault()
    const next = CATEGORIES[n]!
    go(next.id)
    tabs.current[next.id]?.focus()
  }

  return (
    <div className="st-page">
      <header className="st-header">
        <h1 className="serif st-title">Settings</h1>
        <div className="st-search">
          <IconSearch />
          <input
            ref={search}
            className="st-search-input"
            value={query}
            placeholder="Search settings"
            aria-label="Search settings"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {query && (
            <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQuery('')}>
              <IconClose />
            </button>
          )}
        </div>
      </header>
      <div className="st-body-wrap">
        <nav className="st-nav" role="tablist" aria-orientation="vertical" aria-label="Settings categories" onKeyDown={onNavKey}>
          {CATEGORIES.map((c) => {
            const active = !searching && c.id === category
            return (
              <button
                key={c.id}
                ref={(el) => {
                  tabs.current[c.id] = el
                }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={c.id === category ? 0 : -1}
                className={`st-nav-item${active ? ' active' : ''}`}
                onClick={() => go(c.id)}
              >
                {c.label}
              </button>
            )
          })}
        </nav>
        <main className="st-content" role="tabpanel">
          {groups.length === 0 && (
            <div className="st-empty">
              <p className="serif st-empty-title">Nothing matches “{query.trim()}”.</p>
              <p className="st-desc">Try a simpler word, like theme, sidebar or shortcut.</p>
            </div>
          )}
          {groups.map((g) => {
            const cat = CATEGORIES.find((c) => c.id === g.category)!
            return (
              <section key={g.category} className="st-group" aria-label={cat.label}>
                <h2 className="serif st-cat-title">{cat.label}</h2>
                {!searching && <p className="st-desc st-blurb">{cat.blurb}</p>}
                <div className="st-card">
                  {g.entries.map((e) => (
                    <Row key={e.id} entry={e} ctx={ctx} />
                  ))}
                </div>
              </section>
            )
          })}
        </main>
      </div>
    </div>
  )
}
