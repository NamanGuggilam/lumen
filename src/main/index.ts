import { app } from 'electron'
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings'
import { BrowserWindowController } from './browserWindow'
import { registerIpc } from './ipc'
import { buildMenu } from './menu'
import { ShortcutDispatcher } from './shortcuts'

if (process.env.LUMEN_USER_DATA) app.setPath('userData', process.env.LUMEN_USER_DATA)

// Sites sniff "Electron/" and the app name to block embedded browsers; present as plain Chrome.
app.userAgentFallback = app.userAgentFallback
  .replace(/\sElectron\/\S+/, '')
  .replace(new RegExp(`\\s${app.getName()}\\/\\S+`, 'i'), '')

process.on('uncaughtException', (err) => console.error('[main] uncaught', err))
process.on('unhandledRejection', (err) => console.error('[main] unhandled rejection', err))

// Phase 1: in-memory settings with schema defaults. Phase 2 persists them in SQLite.
let settings: Settings = DEFAULT_SETTINGS
const getSettings = () => settings

const windows = new Set<BrowserWindowController>()
const focused = () => [...windows].find((w) => w.win.isFocused()) ?? [...windows][0] ?? null

const shortcuts = new ShortcutDispatcher(process.platform, (id) => focused()?.run(id))

function createWindow(): BrowserWindowController {
  const w = new BrowserWindowController({
    getSettings,
    shortcuts,
    startUrl: process.env.LUMEN_START_URL || settings.startup.homeUrl,
    onClosed: () => windows.delete(w),
  })
  windows.add(w)
  return w
}

void app.whenReady().then(() => {
  shortcuts.setBindings(settings.shortcuts)
  buildMenu(settings.shortcuts, (id) => shortcuts.dispatch(id))
  registerIpc((sender) => [...windows].find((w) => w.isUiSender(sender)) ?? null)
  if (process.env.LUMEN_TEST) {
    ;(globalThis as Record<string, unknown>).__lumen = { windows, focused, getSettings, setSettings: (s: Settings) => (settings = s) }
  }
  createWindow()

  app.on('activate', () => {
    if (windows.size === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
