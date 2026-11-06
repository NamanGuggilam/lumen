import { SEED_SPACES, type BrowserSnapshot, type Folder, type Space, type TabView } from '../../../../shared/model'
import { DEFAULT_SETTINGS } from '../../../../shared/settings'

const NOW = 1_760_000_000_000

const spaces: Space[] = SEED_SPACES.map((s, i) => ({
  id: `space-${i + 1}`,
  name: s.name,
  color: s.color,
  icon: s.icon,
  order: i,
  createdAt: NOW,
  partition: `persist:space-${i + 1}`,
}))

const swatch = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${color}"/></svg>`)}`

let seq = 0
function tab(spaceId: string, title: string, url: string, over: Partial<TabView> & { order: number }): TabView {
  seq += 1
  return {
    id: `tab-${seq}`,
    spaceId,
    folderId: null,
    parentId: null,
    url,
    title,
    faviconUrl: swatch(`hsl(${(seq * 47) % 360} 60% 55%)`),
    pinned: false,
    createdAt: NOW,
    lastFocusedAt: NOW,
    live: true,
    loading: false,
    progress: 1,
    audible: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    crashed: false,
    ...over,
  }
}

const folders: Folder[] = [{ id: 'folder-1', spaceId: 'space-1', name: 'Papers', collapsed: false, order: 0 }]

const tabs: TabView[] = [
  // Physics
  tab('space-1', 'arXiv', 'https://arxiv.org/', { order: 0, pinned: true, pinnedUrl: 'https://arxiv.org/' }),
  tab('space-1', 'Desmos', 'https://www.desmos.com/calculator', { order: 1, pinned: true, pinnedUrl: 'https://www.desmos.com/calculator' }),
  tab('space-1', 'Kerr–Newman ISCO · GitHub', 'https://github.com/NamanGuggilam/kn-isco/issues/4', {
    order: 2,
    pinned: true,
    pinnedUrl: 'https://github.com/NamanGuggilam/kn-isco',
  }),
  tab('space-1', 'Overleaf', 'https://www.overleaf.com/project', { order: 3, pinned: true, pinnedUrl: 'https://www.overleaf.com/project', muted: true }),
  tab('space-1', 'Catastrophe theory: swallowtail', 'https://en.wikipedia.org/wiki/Swallowtail_catastrophe', {
    order: 0,
    folderId: 'folder-1',
  }),
  tab('space-1', 'ER=EPR (Maldacena, Susskind)', 'https://arxiv.org/abs/1306.0533', { order: 1, folderId: 'folder-1' }),
  tab('space-1', 'Loading a very long page title that should truncate nicely', 'https://example.com/slow', {
    order: 0,
    loading: true,
    progress: 0.55,
    canGoBack: true,
  }),
  tab('space-1', 'Lo-fi physics study mix - YouTube Music', 'https://music.youtube.com/watch?v=x', { order: 1, audible: true }),
  tab('space-1', 'Inbox', 'https://mail.google.com/', { order: 2, live: false }),
  // Apps
  tab('space-2', 'NotchPad', 'https://github.com/NamanGuggilam/NotchPad', { order: 0, pinned: true, pinnedUrl: 'https://github.com/NamanGuggilam/NotchPad' }),
  tab('space-2', 'Porchlight', 'https://github.com/NamanGuggilam/Porchlight', { order: 0 }),
  tab('space-2', 'Electron docs', 'https://www.electronjs.org/docs/latest', { order: 1 }),
  // School
  tab('space-3', 'Canvas', 'https://canvas.example.edu/', { order: 0, pinned: true, pinnedUrl: 'https://canvas.example.edu/' }),
  tab('space-3', 'Calc II notes', 'https://docs.google.com/document/d/1', { order: 0 }),
]

export const MOCK_SNAPSHOT: BrowserSnapshot = {
  platform: 'darwin',
  settings: DEFAULT_SETTINGS,
  sidebar: { width: 248, collapsed: false },
  spaces,
  folders,
  tabs,
  activeSpaceId: 'space-1',
  activeTabId: tabs.find((t) => t.loading)!.id,
  toasts: [{ id: 'toast-1', kind: 'archived', text: '3 tabs archived', archivedIds: ['a1', 'a2', 'a3'] }],
  edges: {
    left: { mode: 'pinned', width: 248, visible: true, floating: false },
    right: { mode: 'auto', width: 360, visible: false, floating: false },
  },
  panels: [],
  activePanelId: null,
  nowPlaying: null,
  split: null,
  focusMode: false,
}
