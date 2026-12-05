import type { PaletteItem, PaletteResults } from '../../../../shared/palette'
import { PaletteCard } from '../../overlay/palette/PaletteCard'

const noop = () => {}
const rect = { x: 0, y: 0, width: 800, height: 400 }
const fav = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hue} 35% 52%)"/></svg>`)}`

const research = { id: 's2', name: 'Research', color: '#6f8fb5' }
const item = (key: string, section: PaletteItem['section'], title: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({
  key,
  section,
  title,
  score: 1,
  action: { kind: 'open', url: `https://${key}.example` },
  ...extra,
})

const searchTop = (q: string): PaletteItem =>
  item('top', 'top', `Search Google for “${q}”`, { action: { kind: 'search', query: q } })

const empty: PaletteResults = {
  query: '',
  top: null,
  sections: [
    {
      section: 'tabs',
      items: [
        item('t1', 'tabs', 'Kerr metric — Wikipedia', { subtitle: 'en.wikipedia.org/wiki/Kerr_metric', faviconUrl: fav(210), action: { kind: 'switchTab', tabId: 't1' } }),
        item('t2', 'tabs', 'arXiv listing — gr-qc', { subtitle: 'arxiv.org/list/gr-qc/new', faviconUrl: fav(20), action: { kind: 'switchTab', tabId: 't2' } }),
        item('t3', 'tabs', 'Desmos | Graphing Calculator', { subtitle: 'desmos.com/calculator', faviconUrl: fav(140), action: { kind: 'switchTab', tabId: 't3' } }),
      ],
    },
    {
      section: 'actions',
      items: [
        item('a1', 'actions', 'New Tab', { shortcut: 'CmdOrCtrl+T', action: { kind: 'command', id: 'tab.new' } }),
        item('a2', 'actions', 'Reopen Done / Closed Tab', { shortcut: 'CmdOrCtrl+Shift+T', action: { kind: 'command', id: 'tab.reopen' } }),
      ],
    },
  ],
}

const typed: PaletteResults = {
  query: 'kerr',
  top: searchTop('kerr'),
  sections: [
    {
      section: 'tabs',
      items: [
        item('t1', 'tabs', 'Kerr metric — Wikipedia', {
          subtitle: 'en.wikipedia.org/wiki/Kerr_metric',
          faviconUrl: fav(210),
          titleMatches: [[0, 4]],
          action: { kind: 'switchTab', tabId: 't1' },
        }),
        item('t4', 'tabs', 'Kerr–Newman ISCO notes', {
          subtitle: 'notes.example/kerr-newman',
          faviconUrl: fav(330),
          titleMatches: [[0, 4]],
          space: research,
          action: { kind: 'switchTab', tabId: 't4' },
        }),
      ],
    },
    {
      section: 'content',
      items: [
        item('c1', 'content', 'Lecture 7: geodesics', {
          subtitle: '…the innermost stable Kerr orbit shrinks as the spin grows, down to…',
          subtitleMatch: [22, 26],
          space: research,
          action: { kind: 'findInTab', tabId: 't9', text: 'kerr' },
        }),
      ],
    },
    {
      section: 'bookmarks',
      items: [
        item('b1', 'bookmarks', 'Kerr metric (Wikipedia)', {
          subtitle: 'Bookmarks bar / Physics · en.wikipedia.org/wiki/Kerr_metric',
          titleMatches: [[0, 4]],
        }),
      ],
    },
    {
      section: 'history',
      items: [
        item('h1', 'history', 'Roy Kerr and the rotating black hole', { subtitle: 'quantamagazine.org/kerr', faviconUrl: fav(40), titleMatches: [[4, 8]] }),
      ],
    },
    {
      section: 'archived',
      items: [
        item('r1', 'archived', 'Kerr geodesics in Mathematica', {
          subtitle: 'mathematica.stackexchange.com',
          faviconUrl: fav(260),
          titleMatches: [[0, 4]],
          action: { kind: 'restoreArchived', id: 'r1' },
        }),
      ],
    },
    {
      section: 'actions',
      items: [
        item('a3', 'actions', 'Open Settings…', { shortcut: 'CmdOrCtrl+,', titleMatches: [], action: { kind: 'command', id: 'settings.open' } }),
      ],
    },
    {
      section: 'suggestions',
      items: [
        item('s1', 'suggestions', 'kerr metric', { titleMatches: [[0, 4]], action: { kind: 'search', query: 'kerr metric' } }),
        item('s2', 'suggestions', 'kerr newman black hole', { titleMatches: [[0, 4]], action: { kind: 'search', query: 'kerr newman black hole' } }),
      ],
    },
  ],
}

const none: PaletteResults = { query: 'zxqv', top: searchTop('zxqv'), sections: [] }
const loading: PaletteResults = {
  ...typed,
  sections: typed.sections.filter((s) => s.section !== 'suggestions'),
}

function Case({ label, results, loadingSuggestions, selected }: { label: string; results: PaletteResults; loadingSuggestions?: boolean; selected?: string }) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span className="caps">{label}</span>
      <PaletteCard
        static
        autoFocus={false}
        glass={false}
        results={results}
        query={results.query}
        onQuery={noop}
        onExecute={noop}
        onClose={noop}
        loadingSuggestions={loadingSuggestions}
        contentRect={rect}
        defaultSelectedKey={selected}
      />
    </div>
  )
}

/** ⌘T palette: empty defaults, a full typed query, no results, and suggestions still loading. */
export function PaletteSection() {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-6)' }}>
      <Case label="Empty query" results={empty} />
      <Case label="Typed query, all sections (tab row selected)" results={typed} selected="tabs:t4" />
      <Case label="No results" results={none} />
      <Case label="Loading suggestions" results={loading} loadingSuggestions />
    </div>
  )
}
