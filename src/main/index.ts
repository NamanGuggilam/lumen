import { app } from 'electron'
import { BrowserWindowController } from './browserWindow'
import { AppCore } from './core'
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

const windows = new Set<BrowserWindowController>()
const focused = () => [...windows].find((w) => w.win.isFocused()) ?? [...windows][0] ?? null

let core: AppCore
const shortcuts = new ShortcutDispatcher(process.platform, (id) => focused()?.run(id))

function createWindow(): BrowserWindowController {
  const w = new BrowserWindowController({ core, shortcuts, onClosed: () => windows.delete(w) })
  windows.add(w)
  return w
}

void app.whenReady().then(() => {
  core = new AppCore({
    userDataDir: app.getPath('userData'),
    startUrl: process.env.LUMEN_START_URL,
    liveInfo: () => ({
      activeTabIds: [...windows].flatMap((w) => w.focusedTabIds()),
      audibleTabIds: [...windows].flatMap((w) => w.audibleTabIds()),
    }),
  })
  core.launch()

  const applyShortcuts = () => {
    shortcuts.setBindings(core.settings.shortcuts)
    buildMenu(core.settings.shortcuts, (id) => shortcuts.dispatch(id))
  }
  applyShortcuts()
  core.onSettings((next, prev) => {
    if (JSON.stringify(next.shortcuts) !== JSON.stringify(prev.shortcuts)) applyShortcuts()
  })

  registerIpc(core, (sender) => [...windows].find((w) => w.isUiSender(sender)) ?? null)
  if (process.env.LUMEN_TEST) (globalThis as Record<string, unknown>).__lumen = { windows, focused, core }
  createWindow()

  app.on('activate', () => {
    if (windows.size === 0) createWindow()
  })
})

let shutDown = false
app.on('before-quit', () => {
  if (shutDown || !core) return
  shutDown = true
  core.shutdown([...windows].flatMap((w) => w.focusedTabIds()))
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
