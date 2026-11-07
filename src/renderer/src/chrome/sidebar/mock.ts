import { SEED_SPACES, type ArchivedTab, type BrowserSnapshot, type Folder, type Space, type TabView } from '../../../../shared/model'
import { DEFAULT_SETTINGS } from '../../../../shared/settings'

const NOW = 1_760_000_000_000

const MOCK_ICONS = ['lucide:flask-conical', 'lucide:code', 'lucide:graduation-cap']
const spaces: Space[] = SEED_SPACES.map((s, i) => ({
  id: `space-${i + 1}`,
  name: s.name,
  color: s.color,
  icon: MOCK_ICONS[i] ?? s.icon,
  order: i,
  createdAt: NOW,
  partition: `persist:space-${i + 1}`,
}))
spaces.push({
  id: 'space-inbox',
  name: 'Inbox',
  color: '#8a9a7b',
  order: 99,
  createdAt: NOW,
  partition: 'persist:space-inbox',
  kind: 'inbox',
})

const folders: Folder[] = [
  { id: 'folder-mail', spaceId: 'space-1', name: 'Mail', collapsed: false, order: 2 },
  { id: 'folder-read', spaceId: 'space-1', name: 'Reading', collapsed: true, order: 5 },
]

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

const tabs: TabView[] = [
  // Physics
  tab('space-1', 'arXiv', 'https://arxiv.org/', { order: 0, pinned: true, pinnedUrl: 'https://arxiv.org/' }),
  tab('space-1', 'Desmos', 'https://www.desmos.com/calculator', { order: 1, pinned: true, pinnedUrl: 'https://www.desmos.com/calculator' }),
  tab('space-1', 'Kerr–Newman ISCO · GitHub', 'https://github.com/NamanGuggilam/kn-isco/issues/4', {
    id: 'tab-kn',
    order: 2,
    pinned: true,
    pinnedUrl: 'https://github.com/NamanGuggilam/kn-isco',
  }),
  tab('space-1', 'kn-isco: pull requests', 'https://github.com/NamanGuggilam/kn-isco/pulls', { order: 0, parentId: 'tab-kn' }),
  tab('space-1', 'kn-isco: issue #4', 'https://github.com/NamanGuggilam/kn-isco/issues/4', { order: 1, parentId: 'tab-kn' }),
  tab('space-1', 'Overleaf', 'https://www.overleaf.com/project', { order: 3, pinned: true, pinnedUrl: 'https://www.overleaf.com/project', muted: true }),
  tab('space-1', 'Papers reading list', 'https://arxiv.org/list/gr-qc/new', { id: 'tab-papers', order: 0, customTitle: 'Papers' }),
  tab('space-1', 'Catastrophe theory: swallowtail', 'https://en.wikipedia.org/wiki/Swallowtail_catastrophe', { order: 0, parentId: 'tab-papers' }),
  tab('space-1', 'ER=EPR (Maldacena, Susskind)', 'https://arxiv.org/abs/1306.0533', { order: 1, parentId: 'tab-papers' }),
  tab('space-1', 'Kerr geodesics', 'https://en.wikipedia.org/wiki/Kerr_metric', { id: 'tab-kerr', order: 1, collapsed: true }),
  tab('space-1', 'ISCO of Kerr–Newman', 'https://arxiv.org/abs/gr-qc/0001', { order: 0, parentId: 'tab-kerr' }),
  tab('space-1', 'Penrose process notes', 'https://arxiv.org/abs/gr-qc/0002', { order: 1, parentId: 'tab-kerr' }),
  tab('space-1', 'Loading a very long page title that should truncate nicely', 'https://example.com/slow', {
    order: 2,
    loading: true,
    progress: 0.55,
    canGoBack: true,
  }),
  tab('space-1', 'Lo-fi physics study mix - YouTube Music', 'https://music.youtube.com/watch?v=x', { order: 3, audible: true }),
  tab('space-1', 'Gmail', 'https://mail.google.com/', { order: 0, folderId: 'folder-mail', live: false }),
  tab('space-1', 'Calendar', 'https://calendar.google.com/', { order: 1, folderId: 'folder-mail' }),
  tab('space-1', 'Drive', 'https://drive.google.com/', { order: 2, folderId: 'folder-mail' }),
  tab('space-1', 'Griffiths: Electrodynamics', 'https://example.com/griffiths', { order: 0, folderId: 'folder-read' }),
  tab('space-1', 'Carroll: Spacetime and Geometry', 'https://example.com/carroll', { order: 1, folderId: 'folder-read' }),
  // Inbox
  tab('space-inbox', 'Shared: Kerr-Newman ISCO draft', 'https://docs.google.com/document/d/2', { order: 0 }),
  tab('space-inbox', 'Link from Messages', 'https://example.com/shared-link', { order: 1 }),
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
  profiles: [
    { id: 'personal', name: 'Personal', partition: 'persist:profile-personal', color: '#7c6cff', createdAt: NOW },
    { id: 'school', name: 'School', partition: 'persist:profile-school', color: '#2f9e6f', createdAt: NOW },
  ],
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

export const MOCK_ARCHIVE: ArchivedTab[] = [
  { id: 'a1', spaceId: 'space-1', url: 'https://arxiv.org/abs/1306.0533', title: 'ER=EPR (Maldacena, Susskind)', archivedAt: NOW - 5 * 60_000, reason: 'manual' },
  { id: 'a2', spaceId: 'space-1', url: 'https://www.desmos.com/calculator', title: 'Desmos graphing calculator', archivedAt: NOW - 3 * 3_600_000, reason: 'auto' },
  { id: 'a3', spaceId: 'space-2', url: 'https://www.electronjs.org/docs/latest', title: 'Electron docs', archivedAt: NOW - 2 * 86_400_000, reason: 'manual' },
]

export const MOCK_NOW = NOW
