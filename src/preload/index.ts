import { contextBridge, ipcRenderer } from 'electron'
import { EVENT_CHANNELS, INVOKE_CHANNELS, type BrowserAPI, type EventChannel, type InvokeChannel } from '../shared/ipc'
import { PANEL_EVENT_CHANNELS, PANEL_INVOKE_CHANNELS } from '../shared/panelChannels'

const invokeAllowed = new Set<string>([...INVOKE_CHANNELS, ...PANEL_INVOKE_CHANNELS])
const eventAllowed = new Set<string>([...EVENT_CHANNELS, ...PANEL_EVENT_CHANNELS])

const api: BrowserAPI = {
  platform: process.platform,
  invoke: ((channel: InvokeChannel, payload?: unknown) => {
    if (!invokeAllowed.has(channel)) return Promise.reject(new Error(`blocked channel ${channel}`))
    return ipcRenderer.invoke(channel, payload)
  }) as BrowserAPI['invoke'],
  on: ((channel: EventChannel, cb: (data: unknown) => void) => {
    if (!eventAllowed.has(channel)) throw new Error(`blocked channel ${channel}`)
    const listener = (_e: Electron.IpcRendererEvent, data: unknown) => cb(data)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }) as BrowserAPI['on'],
}

contextBridge.exposeInMainWorld('browserAPI', api)
