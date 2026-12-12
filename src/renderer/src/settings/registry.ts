/**
 * The single settings registry: every leaf path of the zod schema maps to a
 * control definition with hand-written, user-facing copy. Option values and
 * numeric bounds are read from the schema so they cannot drift; the coverage
 * test (tests/unit/settings/coverage.test.ts) fails when this and the schema
 * disagree. Pure module: no React, importable from node tests.
 */
import { COMMANDS, COMMAND_IDS, type CommandId } from '../../../shared/commands'
import type { Settings } from '../../../shared/settings'
import { describeLeaf } from './schemaPaths'
import { MUSIC_SERVICE_LABELS } from '../../../shared/panels'

export type CategoryId =
  | 'general'
  | 'appearance'
  | 'sidebars'
  | 'tabs'
  | 'spaces'
  | 'rightPanel'
  | 'zen'
  | 'shortcuts'
  | 'privacy'
  | 'passwords'
  | 'extensions'
  | 'advanced'

export const CATEGORIES: { id: CategoryId; label: string; blurb: string }[] = [
  { id: 'general', label: 'General', blurb: 'You, your start page, search and downloads.' },
  { id: 'appearance', label: 'Appearance', blurb: 'Colour, glass, density and motion.' },
  { id: 'sidebars', label: 'Sidebars', blurb: 'How the side panels appear and behave.' },
  { id: 'tabs', label: 'Tabs', blurb: 'Closing and restoring.' },
  { id: 'spaces', label: 'Spaces', blurb: 'Names, colours and order.' },
  { id: 'rightPanel', label: 'Right panel', blurb: 'Web panels, music and Now Playing.' },
  { id: 'zen', label: 'Zen', blurb: 'One switch for a calm Mac: the browser goes quiet and distracting sites rest.' },
  { id: 'shortcuts', label: 'Shortcuts', blurb: 'Click a shortcut, then press the keys you want.' },
  { id: 'privacy', label: 'Privacy & security', blurb: 'Blocking, permissions and clearing data.' },
  { id: 'passwords', label: 'Passwords', blurb: 'Saved logins, kept in the macOS Keychain. No extension needed.' },
  { id: 'extensions', label: 'Extensions', blurb: 'Chrome extensions for each profile.' },
  { id: 'advanced', label: 'Advanced', blurb: 'Custom CSS, import, export and reset.' },
]

export interface Option {
  value: string
  label: string
}

export type Control =
  | { kind: 'toggle'; invert?: boolean }
  | { kind: 'segmented'; options: Option[] }
  | { kind: 'select'; options: Option[] }
  | {
      kind: 'slider'
      min: number
      max: number
      step: number
      format: (v: number) => string
      /** Labels under the ends of the track, e.g. ['Faster', 'Slower']. */
      ends?: [string, string]
      /** Nullable settings: a "Never" option (value null) with this label. */
      neverLabel?: string
      /** Value to use when switching "Never" off. */
      fallback?: number
    }
  | { kind: 'text'; placeholder?: string; maxLength?: number; mono?: boolean }
  | { kind: 'accent' }
  /** Optional colour: Default ('') or a hex value. */
  | { kind: 'color' }
  | { kind: 'folder' }
  | { kind: 'list'; placeholder: string; maxItems?: number }
  /** Dock icon: previews of each choice. */
  | { kind: 'appIcon'; options: Option[] }
  /** Several of a fixed set (an array of enum values). */
  | { kind: 'multi'; options: Option[] }
  | { kind: 'shortcut'; command: CommandId }
  | { kind: 'css' }
  /** One of the installed extensions (or None): lists extensions:list. */
  | { kind: 'extension' }
  | { kind: 'onboarding' }
  | { kind: 'section'; section: SectionId }

/** Settings-page blocks that are not a single schema value. */
export type SectionId =
  | 'spaces'
  | 'profiles'
  | 'panels'
  | 'adblockStatus'
  | 'permissions'
  | 'clearData'
  | 'importExport'
  | 'resetAll'
  | 'defaultBrowser'
  | 'shortcutsReset'
  | 'theme'
  | 'extensions'
  | 'passwords'

export interface Entry {
  /** Schema path ("appearance.glass.blur") for settings; "section.<id>" for blocks. */
  id: string
  category: CategoryId
  label: string
  description: string
  keywords: string[]
  control: Control
  /** Hide the row unless this holds (e.g. custom search template). */
  visibleIf?: (s: Settings) => boolean
  /** Hide the row on other platforms (`process.platform` / `browserAPI.platform` values). */
  platforms?: readonly string[]
}

// ── builders ────────────────────────────────────────────────────────────────

function optionsFor(path: string, labels: Record<string, string>): Option[] {
  const info = describeLeaf(path)
  const values = info?.options ?? []
  return values.map((value) => ({ value, label: labels[value] ?? value }))
}

function bounds(path: string): { min: number; max: number } {
  const info = describeLeaf(path)
  return { min: info?.min ?? 0, max: info?.max ?? 100 }
}

const px = (v: number) => `${Math.round(v)} px`
const pct = (v: number) => `${Math.round(v * 100)}%`
const ms = (v: number) => `${Math.round(v)} ms`

interface Def {
  label: string
  description: string
  keywords?: string[]
  visibleIf?: Entry['visibleIf']
  platforms?: Entry['platforms']
}

const REG: Entry[] = []
function add(path: string, category: CategoryId, d: Def, control: Control): void {
  REG.push({ id: path, category, label: d.label, description: d.description, keywords: d.keywords ?? [], control, visibleIf: d.visibleIf, platforms: d.platforms })
}
const toggle = (path: string, c: CategoryId, d: Def, invert = false) => add(path, c, d, { kind: 'toggle', invert })
const segmented = (path: string, c: CategoryId, d: Def, labels: Record<string, string>) =>
  add(path, c, d, { kind: 'segmented', options: optionsFor(path, labels) })
const select = (path: string, c: CategoryId, d: Def, labels: Record<string, string>) =>
  add(path, c, d, { kind: 'select', options: optionsFor(path, labels) })
function slider(
  path: string,
  c: CategoryId,
  d: Def,
  o: { step: number; format: (v: number) => string; min?: number; max?: number; ends?: [string, string]; neverLabel?: string; fallback?: number },
): void {
  const b = bounds(path)
  add(path, c, d, {
    kind: 'slider',
    min: o.min ?? b.min,
    max: o.max ?? b.max,
    step: o.step,
    format: o.format,
    ends: o.ends,
    neverLabel: o.neverLabel,
    fallback: o.fallback,
  })
}

// ── General ─────────────────────────────────────────────────────────────────
add('profile.name', 'general', { label: 'Your name', description: 'Used in the greeting on a new tab.', keywords: ['profile', 'greeting', 'welcome'] }, { kind: 'text', placeholder: 'Optional', maxLength: 60 })
add('startup.homeUrl', 'general', { label: 'Start page', description: 'The page Lumen opens as home.', keywords: ['home', 'homepage', 'url', 'launch'] }, { kind: 'text', placeholder: 'https://www.google.com', mono: true })
select('search.engine', 'general', { label: 'Search engine', description: 'Used when you type words into the address bar.', keywords: ['google', 'duckduckgo', 'kagi', 'bing', 'brave', 'omnibox'] }, {
  google: 'Google',
  duckduckgo: 'DuckDuckGo',
  kagi: 'Kagi',
  bing: 'Bing',
  brave: 'Brave Search',
  custom: 'Custom…',
})
add('search.customTemplate', 'general', { label: 'Custom search address', description: 'Put %s where the search words go.', keywords: ['template', 'url', 'query'], visibleIf: (s) => s.search.engine === 'custom' }, { kind: 'text', placeholder: 'https://example.com/search?q=%s', mono: true })
toggle('search.suggestions', 'general', { label: 'Search suggestions', description: 'Show web suggestions from your search engine while you type in ⌘T.', keywords: ['autocomplete', 'omnibox', 'palette'] })
slider('palette.maxPerSection', 'general', { label: 'Results per section', description: 'How many tabs, history items, archived tabs and actions ⌘T shows in each group.', keywords: ['palette', 'command', 'new tab', 'results'] }, { step: 1, format: (v) => String(Math.round(v)) })
toggle('peek.fromLockedTabs', 'tabs', { label: 'Peek links from Locked tabs', description: 'Links in a Locked tab that go to another site open in a preview card, so the Locked tab stays put.', keywords: ['peek', 'preview', 'pinned', 'popup'] })
toggle('peek.modifierClick', 'tabs', { label: 'Peek with ⌘⇧-click', description: 'Hold ⌘⇧ (Ctrl+Shift) while clicking a link to preview it instead of opening a tab.', keywords: ['peek', 'preview', 'modifier', 'click'] })
toggle('palette.includeArchived', 'general', { label: 'Search archived tabs', description: 'Include tabs from the Archive in ⌘T results.', keywords: ['palette', 'done', 'archive', 'restore'] })
toggle('palette.searchPageText', 'general', { label: 'Search inside open pages', description: 'Typing in ⌘T also finds text in the pages you have open. Private Spaces are never searched, and nothing is saved.', keywords: ['palette', 'content', 'text', 'find', 'open pages'] })
add('downloads.directory', 'general', { label: 'Downloads folder', description: 'Where downloaded files are saved.', keywords: ['save', 'location', 'directory', 'path'] }, { kind: 'folder' })
toggle('downloads.askWhereToSave', 'general', { label: 'Ask where to save each file', description: 'Choose a location every time you download something.', keywords: ['prompt', 'save as'] })
add('startup.onboardingDone', 'general', { label: 'Welcome tour', description: 'Replay the first-run welcome the next time Lumen starts.', keywords: ['onboarding', 'intro', 'first run', 'show again'] }, { kind: 'onboarding' })

// ── Appearance ──────────────────────────────────────────────────────────────
toggle('appearance.ambientSpaces', 'appearance', { label: 'Space colours in the sidebar', description: 'Each Space tints the sidebar with a soft glow of its colour, so you can tell Spaces apart at a glance.', keywords: ['ambient', 'tint', 'theme', 'glow', 'colour', 'color', 'space'] })
add('appearance.appIcon', 'appearance', { label: 'App icon', description: 'The icon in the Dock while Lumen is open. Finder always shows Serif L.', keywords: ['icon', 'dock', 'logo', 'glow', 'page card', 'serif'] }, { kind: 'appIcon', options: optionsFor('appearance.appIcon', { serif: 'Serif L', glow: 'Glow', card: 'Page card' }) })
segmented('appearance.theme', 'appearance', { label: 'Theme', description: 'Follow the system, or always use light or dark.', keywords: ['dark mode', 'light mode', 'colour scheme'] }, { system: 'System', light: 'Light', dark: 'Dark' })
add('appearance.accent', 'appearance', { label: 'Accent colour', description: 'Used for focus rings, markers and progress. Default follows the theme.', keywords: ['color', 'highlight', 'terracotta'] }, { kind: 'accent' })
slider('appearance.glass.blur', 'appearance', { label: 'Glass blur', description: 'How frosted the window and overlays look.', keywords: ['frosted', 'vibrancy', 'transparency'] }, { step: 1, format: px })
slider('appearance.glass.tintOpacity', 'appearance', { label: 'Glass tint', description: 'How much warm colour sits over the glass.', keywords: ['opacity', 'transparency'] }, { step: 0.01, format: pct })
segmented('appearance.glass.overlayStyle', 'appearance', { label: 'Overlay style', description: 'Glass blurs the page behind menus; Solid uses an opaque card.', keywords: ['peek', 'palette', 'blur'] }, { glass: 'Glass', solid: 'Solid' })
slider('appearance.glass.snapshotScale', 'appearance', { label: 'Overlay snapshot quality', description: 'Lower is faster; higher is sharper behind glass overlays.', keywords: ['performance', 'resolution', 'scale'] }, { step: 0.025, format: pct, ends: ['Faster', 'Sharper'] })
segmented('appearance.glass.frame', 'appearance', { label: 'Window frame', description: 'Liquid Glass on macOS. Framed keeps the blurred window round everything. Floating takes it away: the tabs, buttons and the page hover over the desktop as separate pieces. Applies to new windows (restart Lumen).', keywords: ['floating', 'hover', 'outline', 'frame', 'border', 'transparent', 'frameless', 'futuristic'] }, { window: 'Framed', none: 'Floating' })
select('appearance.glass.macVibrancy', 'appearance', { label: 'macOS window material', description: 'The system blur behind the window. macOS only.', keywords: ['mac', 'vibrancy', 'sidebar', 'under-window'], platforms: ['darwin'] }, { sidebar: 'Sidebar', 'under-window': 'Under window' })
select('appearance.glass.winMaterial', 'appearance', { label: 'Windows window material', description: 'The system material behind the window. Windows only.', keywords: ['windows', 'mica', 'acrylic'], platforms: ['win32'] }, { mica: 'Mica', acrylic: 'Acrylic' })
segmented('appearance.style', 'appearance', { label: 'Window style', description: 'Classic is warm and neutral. Nebula colours the window frame and sidebar with each Space\'s colour, as a soft gradient. Liquid Glass makes the window see-through and neutral (no Space colour), with tabs, tiles and cards as clear rounded pieces with a bright edge, like macOS. Pick any Space colour with the wheel in a Space\'s editor (right-click a Space → Edit Space).', keywords: ['colour', 'color', 'gradient', 'nebula', 'arc', 'zen', 'theme', 'background', 'tint', 'wheel', 'liquid glass', 'glass', 'translucent', 'transparent', 'tahoe', 'apple'] }, { classic: 'Classic', nebula: 'Nebula', glass: 'Liquid Glass' })
slider('appearance.colorStrength', 'appearance', { label: 'Colour strength', description: 'Nebula only: how much of the Space colour the window takes.', keywords: ['nebula', 'tint', 'intensity', 'saturation', 'gradient', 'colour', 'color'] }, { step: 0.05, format: pct, ends: ['Subtle', 'Strong'] })
segmented('appearance.density', 'appearance', { label: 'Density', description: 'Row and tile height in the sidebar.', keywords: ['compact', 'spacing', 'size'] }, { compact: 'Compact', comfortable: 'Comfortable' })
slider('appearance.pageInset', 'appearance', { label: 'Page inset', description: 'Gap around the page card. Zero runs the page edge to edge.', keywords: ['margin', 'padding', 'card', 'gap'] }, { step: 1, format: px })
slider('appearance.radius', 'appearance', { label: 'Corner radius', description: 'Roundness of the page card, rows and dialogs.', keywords: ['rounded', 'corners'] }, { step: 1, format: px })
add('appearance.colors.light.background', 'appearance', { label: 'Window colour (light)', description: 'Behind the sidebar and around the page card in light mode.', keywords: ['theme', 'background', 'surface', 'color', 'editor'] }, { kind: 'color' })
add('appearance.colors.light.surface', 'appearance', { label: 'Card colour (light)', description: 'Menus, cards and the new-tab page in light mode.', keywords: ['theme', 'surface', 'panel', 'color', 'editor'] }, { kind: 'color' })
add('appearance.colors.dark.background', 'appearance', { label: 'Window colour (dark)', description: 'Behind the sidebar and around the page card in dark mode.', keywords: ['theme', 'background', 'surface', 'color', 'editor'] }, { kind: 'color' })
add('appearance.colors.dark.surface', 'appearance', { label: 'Card colour (dark)', description: 'Menus, cards and the new-tab page in dark mode.', keywords: ['theme', 'surface', 'panel', 'color', 'editor'] }, { kind: 'color' })
add('appearance.font.ui', 'appearance', { label: 'Interface font', description: 'A font installed on your computer. Falls back to the default if missing.', keywords: ['typeface', 'inter'] }, { kind: 'text', placeholder: 'Inter Variable', maxLength: 100 })
add('appearance.font.serif', 'appearance', { label: 'Serif font', description: 'Used for calm moments like the new-tab greeting. Falls back to the default if missing.', keywords: ['typeface', 'newsreader', 'greeting'] }, { kind: 'text', placeholder: 'Newsreader Variable', maxLength: 100 })
slider('appearance.font.size', 'appearance', { label: 'Interface text size', description: 'Base size for sidebar and settings text.', keywords: ['font size', 'zoom', 'bigger', 'smaller'] }, { step: 1, format: px })
slider('appearance.motionScale', 'appearance', { label: 'Animation speed', description: 'Scales every animation. Left is quicker, right is slower.', keywords: ['motion', 'duration', 'speed', 'transitions'] }, {
  step: 0.05,
  format: (v) => (Math.abs(v - 1) < 0.001 ? 'Normal' : v < 1 ? `${(1 / v).toFixed(1)}× faster` : `${v.toFixed(2).replace(/\.?0+$/, '')}× slower`),
  ends: ['Faster', 'Slower'],
})
segmented('appearance.reduceMotion', 'appearance', { label: 'Reduce motion', description: 'Turn animations off. System follows your OS accessibility setting.', keywords: ['accessibility', 'animation', 'a11y'] }, { system: 'System', on: 'On', off: 'Off' })

// ── Sidebars ────────────────────────────────────────────────────────────────
segmented('sidebar.mode', 'sidebars', { label: 'Left sidebar', description: 'Auto-hide slides in when you reach the edge; Pinned stays docked.', keywords: ['pin', 'dock', 'auto-hide', 'tabs'] }, { auto: 'Auto-hide', pinned: 'Pinned' })
segmented('sidebar.side', 'sidebars', { label: 'Sidebar side', description: 'Which window edge holds your tabs.', keywords: ['left', 'right', 'position'] }, { left: 'Left', right: 'Right' })
slider('sidebar.width', 'sidebars', { label: 'Sidebar width', description: 'Drag to make the tab list wider or narrower.', keywords: ['size', 'resize'] }, { step: 2, format: px })
select('sidebar.titleDisplay', 'sidebars', { label: 'Tab titles', description: 'How tab titles show in the sidebar.', keywords: ['favicon', 'truncate', 'names'] }, { full: 'Full title', truncate: 'Shortened', 'favicon-only': 'Icon only' })
toggle('sidebar.showSpaceNames', 'sidebars', { label: 'Show Space names', description: 'Show names next to Space icons.', keywords: ['labels'] })
segmented('sidebar.spaceIconStyle', 'sidebars', { label: 'Space icon style', description: 'How Spaces show in the Space rail.', keywords: ['rail', 'circle', 'icon', 'colour', 'glyph'] }, { circle: 'Colour circle', icon: 'Icon' })
toggle('sidebar.showUrlPill', 'sidebars', { label: 'Show URL pill', description: 'A slim pill under the top bar with the site\'s domain and a lock. Click it to edit the address.', keywords: ['address', 'domain', 'lock', 'secure', 'https', 'url bar'] })
toggle('sidebar.keepRailVisible', 'sidebars', { label: 'Keep Space rail visible when sidebar is hidden', description: 'In auto-hide mode the narrow Space rail stays on screen; the tab list still slides in at the edge.', keywords: ['rail', 'spaces', 'auto-hide', 'always'] })
toggle('sidebar.railPeek', 'sidebars', { label: 'Peek at a Space from the rail', description: 'Hold ⌘ while hovering a Space icon to see its tabs without switching. Click a tab to go to it.', keywords: ['preview', 'hover', 'rail', 'space', 'command'] })
toggle('sidebar.suggestFolders', 'sidebars', { label: 'Suggest folders', description: 'When three or more loose tabs in a Space are on the same site, offer to group them into a folder that also collects new tabs from that site.', keywords: ['smart folder', 'group', 'organize', 'tidy', 'suggestion'] })
toggle('sidebar.subpagesOnCmdClick', 'tabs', { label: 'Links open as subpages', description: 'A page a link opens in a new tab (click or ⌘-click) sits right below the page that opened it, in the same folder.', keywords: ['subpage', 'nested', 'child', 'command click', 'tree', 'folder', 'opener'] })
toggle('sidebar.collapsed', 'sidebars', { label: 'Start collapsed', description: 'Keep the sidebar contents tucked away until you ask for them.', keywords: ['hide', 'minimise'] })
segmented('rightPanel.mode', 'sidebars', { label: 'Right panel', description: 'Auto-hide slides in at the right edge; Pinned stays docked.', keywords: ['pin', 'dock', 'auto-hide', 'web panel'] }, { auto: 'Auto-hide', pinned: 'Pinned' })
slider('rightPanel.width', 'sidebars', { label: 'Right panel width', description: 'How wide the right panel opens at its Mini size.', keywords: ['size', 'resize'] }, { step: 2, max: 1600, format: px })
slider('rightPanel.wideFraction', 'sidebars', { label: 'Wide panel size', description: 'How much of the window an expanded (Wide) panel covers.', keywords: ['expand', 'spotify', 'size', 'wide'] }, { step: 0.05, format: (v) => `${Math.round(v * 100)}%` })
slider('rightPanel.closeMs', 'sidebars', { label: 'Right panel close animation', description: 'How long the right panel takes to slide away.', keywords: ['speed', 'animation', 'duration', 'motion', 'panel', 'close'] }, { step: 10, format: ms })
slider('rightPanel.maxFraction', 'sidebars', { label: 'Panel drag limit', description: 'How wide you can drag the right panel, as a share of the window.', keywords: ['resize', 'max', 'width'] }, { step: 0.05, format: (v) => `${Math.round(v * 100)}%` })
slider('edges.revealDelayMs', 'sidebars', { label: 'Reveal delay when resting', description: 'Moving toward an edge opens its sidebar at once. This is the wait when the pointer just rests there; sliding along the edge never opens it.', keywords: ['hover', 'edge', 'wait'] }, { step: 10, format: ms })
slider('edges.hideDelayMs', 'sidebars', { label: 'Hide delay', description: 'How long a sidebar lingers after the pointer leaves.', keywords: ['hover', 'edge', 'wait'] }, { step: 10, format: ms })
slider('edges.approachZonePx', 'sidebars', { label: 'Approach zone', description: 'Moving toward an edge opens its sidebar once the pointer is this close (or flies out through it).', keywords: ['detect', 'sense', 'fast', 'edge', 'reveal', 'open'] }, { step: 4, format: px })
slider('edges.approachFlickPxPerMs', 'sidebars', { label: 'Approach zone speed', description: 'How fast the pointer must be moving to open a sidebar from the approach zone. Slower movement opens it only at the edge itself.', keywords: ['accidental', 'drift', 'fast', 'edge', 'reveal', 'open'] }, { step: 0.1, format: (v) => `${v.toFixed(1)} px/ms` })
slider('edges.leaveMarginPx', 'sidebars', { label: 'Leave margin', description: 'How far past its edge the pointer can stray before a revealed sidebar starts to hide.', keywords: ['forgiving', 'close', 'hide', 'edge', 'margin'] }, { step: 4, format: px })
slider('edges.flickPxPerMs', 'sidebars', { label: 'Approach sensitivity', description: 'Moving toward an edge faster than this opens the sidebar instantly. Lower is more eager.', keywords: ['fast', 'instant', 'speed', 'edge', 'flick'] }, { step: 0.01, format: (v) => `${v.toFixed(2)} px/ms` })
slider('edges.openMs', 'sidebars', { label: 'Open animation', description: 'How long a sidebar or the right panel takes to slide in.', keywords: ['speed', 'animation', 'duration', 'motion'] }, { step: 10, format: ms })
slider('edges.closeMs', 'sidebars', { label: 'Close animation', description: 'How long a sidebar or the right panel takes to slide away.', keywords: ['speed', 'animation', 'duration', 'motion'] }, { step: 10, format: ms })
slider('edges.hotZonePx', 'sidebars', { label: 'Edge hot zone', description: 'Minimum width of the trigger strip at each window edge. The whole gutter beside the page always counts.', keywords: ['trigger', 'edge', 'sensitivity'] }, { step: 1, format: px })
toggle('edges.showHints', 'sidebars', { label: 'Edge hints', description: 'Slightly brighten the window edge where a hidden sidebar lives.', keywords: ['sliver', 'indicator', 'glow'] })

// ── Zen ─────────────────────────────────────────────────────────────────────
add('zen.sites', 'zen', { label: 'Sites that rest', description: 'While Zen is on these do not load: Lumen shows a calm card instead, and anything of theirs already playing is paused and muted. A site like youtube.com also covers its subdomains.', keywords: ['zen', 'focus', 'block', 'distracting', 'streaming', 'netflix', 'youtube', 'social'] }, { kind: 'list', placeholder: 'example.com', maxItems: 200 })
add('zen.exceptions', 'zen', { label: 'Never rested', description: 'These stay available even when a site above covers them.', keywords: ['zen', 'allow', 'exception', 'music'] }, { kind: 'list', placeholder: 'music.youtube.com', maxItems: 200 })
toggle('zen.hideChrome', 'zen', { label: 'Zen clears the window', description: 'Hides the sidebars and leaves only the tab you are on in the tab bar. Everything comes back when Zen goes off.', keywords: ['zen', 'focus mode', 'hide', 'sidebar', 'minimal', 'calm'] })

// ── Live clippings ──────────────────────────────────────────────────────────
slider('clippings.refreshMinutes', 'general', { label: 'Refresh live clippings every', description: 'A clipping is a piece of a page pinned to the tab bar (View, Pin Part of This Page). Its page is loaded out of sight this often; a page you have open is read every minute.', keywords: ['clipping', 'clip', 'live', 'tile', 'pin', 'widget', 'refresh'] }, { step: 5, format: (v) => `${Math.round(v)} min` })

// ── Calendar Spaces ─────────────────────────────────────────────────────────
toggle('calendar.spaces', 'general', { label: 'Calendar Spaces', description: 'When an event on your calendar starts and a Space has its name (the event "AP Physics" and the Space "Physics", or the calendar "School" and the Space "School"), Lumen offers to switch to it. Reads the calendars on this Mac; macOS asks for access the first time. Nothing leaves your Mac.', keywords: ['calendar', 'event', 'schedule', 'class', 'meeting', 'space', 'switch', 'google calendar'] })
toggle('calendar.showNext', 'general', { label: 'Show what is next in the tab bar', description: 'The event under way or coming up, at the end of the bar.', keywords: ['calendar', 'up next', 'event'], visibleIf: (s) => s.calendar.spaces })
slider('calendar.leadMinutes', 'general', { label: 'Offer the switch', description: 'How long before the event starts.', keywords: ['calendar', 'minutes', 'before'], visibleIf: (s) => s.calendar.spaces }, { step: 1, format: (v) => (v === 0 ? 'When it starts' : v === 1 ? '1 minute before' : `${Math.round(v)} minutes before`) })

// ── Tabs ────────────────────────────────────────────────────────────────────
segmented('tabs.closeBehavior', 'tabs', { label: 'Closing a tab', description: 'Done moves it to the Archive so you can restore it; Close discards it.', keywords: ['done', 'close', 'archive', 'cmd w'] }, { done: 'Done', close: 'Close' })
segmented('tabs.layout', 'tabs', { label: 'The sidebar shows', description: 'Tabs are always in the bar across the top. The sidebar can list them as well, or keep only your Favorites, locked tabs and folders (clicking a folder then opens its tabs in the bar as a group).', keywords: ['horizontal', 'vertical', 'tab bar', 'tab strip', 'top', 'groups', 'layout', 'sidebar', 'folders'] }, { vertical: 'Tabs too', horizontal: 'Favorites and folders' })
segmented('tabs.newTabPosition', 'tabs', { label: 'New tabs go', description: 'Where new tabs appear in the list.', keywords: ['top', 'bottom', 'order'] }, { top: 'Top', bottom: 'Bottom' })
toggle('tabs.restoreOnLaunch', 'tabs', { label: 'Restore tabs on launch', description: 'Reopen your tabs when Lumen starts.', keywords: ['startup', 'session'] })
toggle('tabs.autoPictureInPicture', 'tabs', { label: 'Pop out videos when you switch tabs', description: 'A playing video keeps going in a small floating window; it goes back when you return to its tab.', keywords: ['picture in picture', 'pip', 'video', 'youtube', 'float', 'mini player'] })
toggle('tabs.fadeIdle', 'tabs', { label: 'Fade tabs you have not visited', description: 'A tab you have not been on for a while slowly fades and narrows, so you can see what is stale. Nothing is closed.', keywords: ['age', 'old', 'stale', 'idle', 'dim', 'fade'] })
slider('tabs.fadeAfterDays', 'tabs', { label: 'Start fading after', description: 'A tab is fully faded at four times this.', keywords: ['age', 'idle', 'fade', 'days'], visibleIf: (s) => s.tabs.fadeIdle }, { step: 1, format: (v) => (v === 1 ? '1 day' : `${Math.round(v)} days`) })
toggle('tabs.paperMode', 'tabs', { label: 'Paper mode', description: 'On a research paper, point at a citation, an equation number, a figure reference or a footnote to see it in a small card without losing your place.', keywords: ['paper', 'arxiv', 'citation', 'reference', 'equation', 'footnote', 'research', 'journal'] })
toggle('tabs.swipeNavigation', 'tabs', { label: 'Swipe to go back and forward', description: 'Two fingers right on a page goes back, left goes forward (unless the page scrolls sideways there).', keywords: ['gesture', 'trackpad', 'history', 'back', 'forward', 'swipe'] })
slider('archive.keepDays', 'tabs', { label: 'Keep archived tabs for', description: 'Older archived tabs are removed.', keywords: ['retention', 'delete', 'days'] }, { min: 1, max: 365, step: 1, format: (v) => (v === 1 ? '1 day' : `${Math.round(v)} days`), neverLabel: 'Forever', fallback: 30 })

// ── Right panel ─────────────────────────────────────────────────────────────
add('panels.musicServices', 'rightPanel', { label: 'Music panels', description: 'Pick one or more. Each gets its own panel in the right panel.', keywords: ['spotify', 'youtube music', 'apple music', 'soundcloud', 'player', 'music'] }, {
  kind: 'multi',
  options: (['spotify', 'youtube-music', 'apple-music', 'soundcloud', 'custom'] as const).map((value) => ({ value, label: value === 'custom' ? 'Custom…' : MUSIC_SERVICE_LABELS[value] })),
})
add('panels.musicCustomUrl', 'rightPanel', { label: 'Custom music address', description: 'A web player to use instead of the presets.', keywords: ['url', 'music'], visibleIf: (s) => s.panels.musicServices.includes('custom') }, { kind: 'text', placeholder: 'https://music.example.com', mono: true })
toggle('nowPlaying.pill', 'rightPanel', { label: 'Now playing in the rail', description: 'Show what the right panel is playing at the foot of its icon rail, with previous, play / pause and next. Sound from tabs never shows there.', keywords: ['media', 'music', 'controls', 'pill', 'spotify', 'pause'] })

// ── Privacy & security ──────────────────────────────────────────────────────
toggle('privacy.adblock', 'privacy', { label: 'Block ads and trackers', description: 'Built in, on in every Space, panel and private Space.', keywords: ['adblock', 'ad blocker', 'tracking', 'ublock'] })
toggle('privacy.trail', 'privacy', { label: 'Keep the trail', description: 'Remembers which page led to which so the Trail page can draw your path. Stays on this Mac; never kept for Incognito Spaces.', keywords: ['trail', 'map', 'path', 'history', 'journey'] })
slider('privacy.trailKeepDays', 'privacy', { label: 'Keep the trail for', description: 'Older days are removed, except days you saved under a name.', keywords: ['trail', 'retention', 'days'], visibleIf: (s) => s.privacy.trail }, { step: 1, format: (v) => (v === 1 ? '1 day' : `${Math.round(v)} days`) })
add('privacy.adblockExceptions', 'privacy', { label: 'Sites where blocking is off', description: 'A site like example.com also covers its subdomains.', keywords: ['allowlist', 'whitelist', 'exceptions', 'hostnames'] }, { kind: 'list', placeholder: 'example.com', maxItems: 500 })
toggle('passwords.autofill', 'passwords', { label: 'Fill saved passwords', description: 'Click a sign-in field to pick one of your saved logins for that site.', keywords: ['autofill', 'login', 'sign in', 'password', 'keychain'] })
toggle('passwords.offerToSave', 'passwords', { label: 'Offer to save passwords', description: 'After you sign in, Lumen asks to save or update the password. Never in Incognito.', keywords: ['save', 'login', 'password', 'remember'] })
toggle('privacy.doNotTrack', 'privacy', { label: 'Ask sites not to track you', description: 'Sends Do Not Track and Global Privacy Control signals. Sites decide whether to honour them.', keywords: ['dnt', 'gpc', 'global privacy control', 'tracking', 'sell'] })
toggle('network.autoRetryOffline', 'advanced', { label: 'Retry when back online', description: 'On the offline page, reload quietly as soon as your connection returns.', keywords: ['offline', 'network', 'reconnect', 'internet'] })
slider('network.offlinePollSeconds', 'advanced', { label: 'Check connection every', description: 'How often Lumen looks for your connection while the offline page is showing.', keywords: ['offline', 'network', 'poll', 'interval'], visibleIf: (s) => s.network.autoRetryOffline }, { step: 1, format: (v) => `${Math.round(v)} s` })

add('extensions.passwordManagerId', 'extensions', { label: 'Password manager extension', description: 'Optional: an extension the Passwords shortcut opens instead of Lumen\'s own passwords.', keywords: ['password', '1password', 'bitwarden', 'keychain', 'login'] }, { kind: 'extension' })

// ── Advanced ────────────────────────────────────────────────────────────────
add('appearance.customCSS', 'advanced', { label: 'Custom CSS', description: 'Style Lumen’s own interface. Applies as you type.', keywords: ['stylesheet', 'theme', 'style', 'userstyle'] }, { kind: 'css' })
toggle('developer.slowMotion', 'advanced', { label: 'Slow motion', description: 'Run every animation ten times slower so it can be inspected.', keywords: ['developer', 'debug', 'animation', 'x10'] })

// ── Shortcuts: one entry per command ────────────────────────────────────────
for (const id of COMMAND_IDS) {
  const def = COMMANDS[id]
  add(
    `shortcuts.${id}`,
    'shortcuts',
    { label: def.label, description: `${def.menu} menu`, keywords: ['shortcut', 'keybinding', 'hotkey', 'keyboard', id] },
    { kind: 'shortcut', command: id },
  )
}

/** Entries that map one-to-one onto schema leaf paths. */
export const REGISTRY: readonly Entry[] = REG

export const REGISTRY_BY_ID: ReadonlyMap<string, Entry> = new Map(REG.map((e) => [e.id, e]))

/** Blocks that are not schema values (lists from the snapshot, actions). Searchable, not part of the coverage test. */
export const EXTRA_ENTRIES: readonly Entry[] = [
  { id: 'section.defaultBrowser', category: 'general', label: 'Default browser', description: 'Open links from other apps in Lumen. They land in your Inbox.', keywords: ['default', 'browser', 'links', 'open with', 'handler'], control: { kind: 'section', section: 'defaultBrowser' } },
  { id: 'section.theme', category: 'appearance', label: 'Theme', description: 'Preview your colours in light and dark, and share them as a theme file.', keywords: ['theme editor', 'preview', 'import', 'export', 'json', 'contrast', 'share'], control: { kind: 'section', section: 'theme' } },
  { id: 'section.spaces', category: 'spaces', label: 'Your Spaces', description: 'Rename, recolour, reorder or delete Spaces.', keywords: ['workspace', 'icon', 'colour', 'private', 'order'], control: { kind: 'section', section: 'spaces' } },
  { id: 'section.profiles', category: 'spaces', label: 'Profiles (logins, not Spaces)', description: 'A profile is a separate set of logins and cookies that Spaces share. Each row lists the Spaces using it. Import Google sign-in into each profile you use for Google.', keywords: ['session', 'login', 'account', 'cookies', 'school', 'work', 'personal'], control: { kind: 'section', section: 'profiles' } },
  { id: 'section.panels', category: 'rightPanel', label: 'Web panels', description: 'Sites that live in the right panel. Rename, reorder, remove or add.', keywords: ['sidebar', 'bookmark', 'add url', 'sites'], control: { kind: 'section', section: 'panels' } },
  { id: 'section.shortcutsReset', category: 'shortcuts', label: 'Reset all shortcuts', description: 'Put every shortcut back to its default.', keywords: ['restore', 'defaults', 'keybindings'], control: { kind: 'section', section: 'shortcutsReset' } },
  { id: 'section.adblockStatus', category: 'privacy', label: 'Ad blocker status', description: 'Whether blocking is ready, and how much it has blocked.', keywords: ['blocked', 'count', 'ready', 'filters'], control: { kind: 'section', section: 'adblockStatus' } },
  { id: 'section.permissions', category: 'privacy', label: 'Site permissions', description: 'Camera, microphone, location and notification requests.', keywords: ['camera', 'microphone', 'location', 'notifications', 'prompt'], control: { kind: 'section', section: 'permissions' } },
  { id: 'section.clearData', category: 'privacy', label: 'Clear browsing data', description: 'Remove history, cookies, cache or the archive for a time range.', keywords: ['delete', 'history', 'cookies', 'cache', 'wipe', 'erase'], control: { kind: 'section', section: 'clearData' } },
  { id: 'section.passwords', category: 'passwords', label: 'Saved passwords', description: 'Import from Vivaldi, Chrome or a CSV file. Show and Copy ask for Touch ID.', keywords: ['password', 'login', 'import', 'vivaldi', 'chrome', 'csv', 'bitwarden', '1password', 'keychain'], control: { kind: 'section', section: 'passwords' } },
  { id: 'section.extensions', category: 'extensions', label: 'Chrome extensions', description: 'Add, turn on or off, pin and remove extensions for a profile.', keywords: ['extension', 'chrome web store', 'add-on', 'plugin', 'pin', 'vpn', 'password manager'], control: { kind: 'section', section: 'extensions' } },
  { id: 'section.importExport', category: 'advanced', label: 'Import and export settings', description: 'Copy your settings as JSON, or paste some in.', keywords: ['backup', 'json', 'restore', 'transfer'], control: { kind: 'section', section: 'importExport' } },
  { id: 'section.resetAll', category: 'advanced', label: 'Reset all settings', description: 'Return every setting to its default.', keywords: ['defaults', 'factory', 'restore'], control: { kind: 'section', section: 'resetAll' } },
]

export const ALL_ENTRIES: readonly Entry[] = [...REG, ...EXTRA_ENTRIES]
