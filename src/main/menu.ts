import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { BRAND } from '../shared/brand'
import { COMMAND_IDS, COMMANDS, type CommandId } from '../shared/commands'
import { CONTEXT_COMMANDS } from './shortcuts'

export interface DevMenu {
  slowMotion: boolean
  toggleSlowMotion(): void
}

export function buildMenu(bindings: Record<CommandId, string>, dispatch: (id: CommandId) => void, dev?: DevMenu): void {
  const isMac = process.platform === 'darwin'
  const item = (id: CommandId): MenuItemConstructorOptions => ({
    label: COMMANDS[id].label,
    accelerator: bindings[id] || undefined,
    // Context commands (⌘↩ for Peek) are shown but never grabbed system-wide: the dispatcher's
    // before-input-event hook handles them only where they apply, so pages keep their own ⌘↩.
    ...(CONTEXT_COMMANDS.has(id) ? { registerAccelerator: false } : {}),
    click: () => dispatch(id),
  })
  const inMenu = (menu: string) => COMMAND_IDS.filter((id) => COMMANDS[id].menu === menu).map(item)

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: BRAND.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    { label: 'File', submenu: [...inMenu('File'), { type: 'separator' }, { label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W', role: 'close' }, ...(isMac ? [] : [{ role: 'quit' } as const])] },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        // Paste as plain text: ⇧⌘V as in Chrome/Vivaldi (Electron only binds ⌥⇧⌘V); the hidden item keeps ⌥⇧⌘V working.
        { role: 'pasteAndMatchStyle', accelerator: 'Shift+CmdOrCtrl+V' },
        { role: 'pasteAndMatchStyle', accelerator: 'Alt+Shift+CmdOrCtrl+V', visible: false, acceleratorWorksWhenHidden: true },
        { role: 'delete' },
        { role: 'selectAll' },
        { type: 'separator' },
        ...inMenu('Edit'),
      ],
    },
    {
      label: 'View',
      submenu: [
        ...inMenu('View'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        // Development builds only: inspect animations at 1/10 speed.
        ...(!app.isPackaged && dev
          ? ([{ type: 'separator' }, { label: 'Slow Motion ×10 (dev)', type: 'checkbox', checked: dev.slowMotion, click: () => dev.toggleSlowMotion() }] as MenuItemConstructorOptions[])
          : []),
      ],
    },
    { label: 'History', submenu: inMenu('History') },
    {
      label: 'Window',
      // The Window-menu commands (tab/Space switching) must be in the Menu too, or their rebound accelerators never reach it.
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, ...inMenu('Window'), { type: 'separator' }, ...(isMac ? [{ role: 'front' } as const] : [])],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
