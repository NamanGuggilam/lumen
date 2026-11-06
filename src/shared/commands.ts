/**
 * Every user-invokable command. Accelerators are defaults only; the live
 * bindings come from `settings.shortcuts`. `CmdOrCtrl` is ⌘ on macOS, Ctrl elsewhere.
 */
export const COMMANDS = {
  'tab.new': { label: 'New Tab', menu: 'File', accelerator: 'CmdOrCtrl+T' },
  'tab.close': { label: 'Close Tab', menu: 'File', accelerator: 'CmdOrCtrl+W' },
  'tab.reopen': { label: 'Reopen Closed Tab', menu: 'File', accelerator: 'CmdOrCtrl+Shift+T' },
  'tab.next': { label: 'Next Tab', menu: 'Window', accelerator: 'Ctrl+Tab' },
  'tab.prev': { label: 'Previous Tab', menu: 'Window', accelerator: 'Ctrl+Shift+Tab' },
  ...spaceCommands(),
  'urlBar.open': { label: 'Open Location…', menu: 'File', accelerator: 'CmdOrCtrl+L' },
  'url.copy': { label: 'Copy URL', menu: 'Edit', accelerator: 'CmdOrCtrl+Shift+C' },
  'nav.back': { label: 'Back', menu: 'History', accelerator: 'CmdOrCtrl+[' },
  'nav.forward': { label: 'Forward', menu: 'History', accelerator: 'CmdOrCtrl+]' },
  'nav.reload': { label: 'Reload Page', menu: 'View', accelerator: 'CmdOrCtrl+R' },
  'nav.hardReload': { label: 'Hard Reload', menu: 'View', accelerator: 'CmdOrCtrl+Shift+R' },
  'sidebar.toggle': { label: 'Toggle Sidebar', menu: 'View', accelerator: 'CmdOrCtrl+S' },
  'zoom.in': { label: 'Zoom In', menu: 'View', accelerator: 'CmdOrCtrl+=' },
  'zoom.out': { label: 'Zoom Out', menu: 'View', accelerator: 'CmdOrCtrl+-' },
  'zoom.reset': { label: 'Actual Size', menu: 'View', accelerator: 'CmdOrCtrl+0' },
  'page.print': { label: 'Print…', menu: 'File', accelerator: 'CmdOrCtrl+P' },
  'page.devtools': { label: 'Developer Tools', menu: 'View', accelerator: 'Alt+CmdOrCtrl+I' },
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
