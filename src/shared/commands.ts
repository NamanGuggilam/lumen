/**
 * Every user-invokable command. Accelerators are defaults only; the live
 * bindings come from `settings.shortcuts`. `CmdOrCtrl` is ⌘ on macOS, Ctrl elsewhere.
 */
export const COMMANDS = {
  'tab.new': { label: 'New Tab', menu: 'File', accelerator: 'CmdOrCtrl+T' },
  /** Done by default (settings.tabs.closeBehavior): the tab moves to the Archive, ⌘⇧T brings it back. */
  'tab.close': { label: 'Done (Close Tab)', menu: 'File', accelerator: 'CmdOrCtrl+W' },
  'tab.reopen': { label: 'Reopen Done / Closed Tab', menu: 'File', accelerator: 'CmdOrCtrl+Shift+T' },
  'tab.next': { label: 'Next Tab', menu: 'Window', accelerator: 'Ctrl+Tab' },
  'tab.prev': { label: 'Previous Tab', menu: 'Window', accelerator: 'Ctrl+Shift+Tab' },
  ...spaceCommands(),
  'urlBar.open': { label: 'Open Location…', menu: 'File', accelerator: 'CmdOrCtrl+L' },
  'url.copy': { label: 'Copy URL', menu: 'Edit', accelerator: 'CmdOrCtrl+Shift+C' },
  'find.open': { label: 'Find…', menu: 'Edit', accelerator: 'CmdOrCtrl+F' },
  'find.next': { label: 'Find Next', menu: 'Edit', accelerator: 'CmdOrCtrl+G' },
  'find.prev': { label: 'Find Previous', menu: 'Edit', accelerator: 'Shift+CmdOrCtrl+G' },
  'nav.back': { label: 'Back', menu: 'History', accelerator: 'CmdOrCtrl+[' },
  'nav.forward': { label: 'Forward', menu: 'History', accelerator: 'CmdOrCtrl+]' },
  'nav.reload': { label: 'Reload Page', menu: 'View', accelerator: 'CmdOrCtrl+R' },
  'nav.hardReload': { label: 'Hard Reload', menu: 'View', accelerator: 'CmdOrCtrl+Shift+R' },
  'sidebar.toggle': { label: 'Left Sidebar: Auto-hide / Pinned', menu: 'View', accelerator: 'CmdOrCtrl+S' },
  'rightPanel.toggle': { label: 'Right Panel: Auto-hide / Pinned', menu: 'View', accelerator: 'Alt+CmdOrCtrl+S' },
  'tabs.toggleLayout': { label: 'Sidebar: List Tabs / Favorites and Folders Only', menu: 'View', accelerator: 'Alt+CmdOrCtrl+B' },
  'appearance.toggleStyle': { label: 'Window Style: Classic / Nebula / Liquid Glass', menu: 'View', accelerator: 'Ctrl+CmdOrCtrl+B' },
  /** One switch shared with the rest of the Mac (the Ledge dock app): calm window, distracting sites rest. */
  'zen.toggle': { label: 'Zen', menu: 'View', accelerator: 'Ctrl+CmdOrCtrl+Z' },
  'focus.toggle': { label: 'Focus Mode', menu: 'View', accelerator: 'Shift+CmdOrCtrl+F' },
  'split.open': { label: 'Open in Split View', menu: 'View', accelerator: 'Shift+CmdOrCtrl+=' },
  'split.close': { label: 'Close Split View', menu: 'View', accelerator: 'Shift+CmdOrCtrl+-' },
  'space.next': { label: 'Next Space', menu: 'Window', accelerator: 'Alt+CmdOrCtrl+Down' },
  'space.prev': { label: 'Previous Space', menu: 'Window', accelerator: 'Alt+CmdOrCtrl+Up' },
  'space.moveDown': { label: 'Move Space Down', menu: 'Window', accelerator: 'Alt+Shift+CmdOrCtrl+Down' },
  'space.moveUp': { label: 'Move Space Up', menu: 'Window', accelerator: 'Alt+Shift+CmdOrCtrl+Up' },
  'tab.moveToSpace': { label: 'Move Tab to Space…', menu: 'File', accelerator: 'Shift+CmdOrCtrl+M' },
  /** Add the current tab to Favorites (or remove it when it already is one). ⌘D is Bookmark in other browsers, left free. */
  /** Arc-style pin: the site goes into the logo grid at the top of the sidebar (shared by the profile's Spaces). */
  'tab.favorite': { label: 'Pin / Unpin Tab', menu: 'File', accelerator: 'CmdOrCtrl+D' },
  'tab.readLater': { label: 'Save to Read Later', menu: 'File', accelerator: 'Shift+CmdOrCtrl+D' },
  'tab.lock': { label: 'Lock / Unlock Tab', menu: 'File', accelerator: 'Alt+CmdOrCtrl+L' },
  /** By hand only (idle tabs are never put to sleep automatically): pages you are not looking at are unloaded and
   * load again, at the same scroll position, when you open them. */
  'tabs.unloadOthers': { label: 'Free Memory (Unload Other Tabs)', menu: 'Window', accelerator: 'Alt+Shift+CmdOrCtrl+U' },
  /** ⌥⌘H is macOS "Hide Others"; Snooze uses ⌥⇧⌘H. */
  'tab.snooze': { label: 'Snooze Tab…', menu: 'File', accelerator: 'Alt+Shift+CmdOrCtrl+H' },
  'peek.expand': { label: 'Open Peek as Tab', menu: 'View', accelerator: 'CmdOrCtrl+Enter' },
  'tab.indent': { label: 'Make Subpage', menu: 'File', accelerator: 'Alt+CmdOrCtrl+Right' },
  'tab.outdent': { label: 'Move Out of Subpage', menu: 'File', accelerator: 'Alt+CmdOrCtrl+Left' },
  'zoom.in': { label: 'Zoom In', menu: 'View', accelerator: 'CmdOrCtrl+=' },
  'zoom.out': { label: 'Zoom Out', menu: 'View', accelerator: 'CmdOrCtrl+-' },
  'zoom.reset': { label: 'Actual Size', menu: 'View', accelerator: 'CmdOrCtrl+0' },
  'page.print': { label: 'Print…', menu: 'File', accelerator: 'CmdOrCtrl+P' },
  'page.devtools': { label: 'Developer Tools', menu: 'View', accelerator: 'Alt+CmdOrCtrl+I' },
  /** Chrome uses Cmd+Shift+J; Alt+CmdOrCtrl+L is already Lock / Unlock Tab. */
  'downloads.open': { label: 'Downloads', menu: 'View', accelerator: 'Shift+CmdOrCtrl+J' },
  /** Live clippings: point at a piece of the page to pin it to the tab bar. */
  'page.clip': { label: 'Pin Part of This Page…', menu: 'View', accelerator: 'Ctrl+CmdOrCtrl+C' },
  /** arXiv abstract or PDF: open the paper's web version, where paper mode works. */
  'page.paperWeb': { label: 'Open Paper as a Web Page (arXiv)', menu: 'View', accelerator: 'Ctrl+CmdOrCtrl+P' },
  /** The map of which page led to which (lumen://trail). */
  'trail.open': { label: 'Trail', menu: 'View', accelerator: 'Shift+CmdOrCtrl+Y' },
  'settings.open': { label: 'Settings…', menu: 'File', accelerator: 'CmdOrCtrl+,' },
  /** Temporary Space for one-off lookups; its tabs clear when you leave it. (⌘K is left to web pages.) */
  'space.quickSearch': { label: 'Quick Search', menu: 'Window', accelerator: 'Alt+CmdOrCtrl+K' },
  /** Settings → Passwords (Lumen's own), or the extension chosen in Settings → Extensions → Password manager. */
  'extensions.passwordManager': { label: 'Passwords', menu: 'Edit', accelerator: 'Shift+CmdOrCtrl+L' },
  'space.new': { label: 'New Space…', menu: 'File', accelerator: 'Alt+CmdOrCtrl+N' },
  /** Opens a tab in the Incognito Space (a private Space, created on first use): nothing is saved after you quit. */
  'tab.incognito': { label: 'New Incognito Tab', menu: 'File', accelerator: 'Shift+CmdOrCtrl+N' },
  /** The page (or your selection) goes into the Claude panel's message box. */
  'page.askClaude': { label: 'Ask Claude About This Page', menu: 'View', accelerator: 'Shift+CmdOrCtrl+K' },
  'folder.new': { label: 'New Folder', menu: 'File', accelerator: 'Alt+Shift+CmdOrCtrl+N' },
  /** The page with its images and styles, to a file you choose (⌘S is the sidebar in Lumen). */
  'page.save': { label: 'Save Page As…', menu: 'File', accelerator: 'Shift+CmdOrCtrl+S' },
  'page.viewSource': { label: 'View Page Source', menu: 'View', accelerator: 'Alt+CmdOrCtrl+U' },
  'nav.stop': { label: 'Stop Loading', menu: 'View', accelerator: 'CmdOrCtrl+.' },
  /** A new note in the right panel's Notes → My notes. */
  'notes.new': { label: 'New Note', menu: 'File', accelerator: 'Shift+CmdOrCtrl+E' },
  /** Show this page in your language (Google Translate's web view), or back to the original. */
  'page.translate': { label: 'Translate Page', menu: 'View', accelerator: 'Alt+CmdOrCtrl+T' },
  /** The page tools card (the ⋯ by the address): translate, zoom, extensions, print, share… */
  'page.tools': { label: 'Page Tools…', menu: 'View', accelerator: 'Alt+CmdOrCtrl+P' },
} as const satisfies Record<string, CommandDef>

function spaceCommands() {
  const out = {} as Record<`space.${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`, CommandDef>
  for (let i = 1; i <= 9; i++)
    out[`space.${i}` as keyof typeof out] = { label: `Space ${i}`, menu: 'Window', accelerator: `CmdOrCtrl+${i}` }
  return out
}

export interface CommandDef {
  label: string
  menu: 'File' | 'Edit' | 'View' | 'History' | 'Window'
  accelerator: string
}

export type CommandId = keyof typeof COMMANDS
export const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[]

export const DEFAULT_SHORTCUTS: Record<CommandId, string> = Object.fromEntries(
  COMMAND_IDS.map((id) => [id, COMMANDS[id].accelerator]),
) as Record<CommandId, string>
