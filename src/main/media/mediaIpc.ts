import { MEDIA_STATE_CHANNEL } from '../../shared/panels'
import type { MediaSource, NowPlayingHub } from './nowPlayingHub'

/** Minimal ipcMain surface (so this is testable without electron). */
export interface IpcOnLike {
  on(channel: string, listener: (event: { sender: { id: number } }, payload: unknown) => void): unknown
}

/**
 * Wires the single media channel to the hub. `resolve` maps the sending
 * webContents id to a tab/panel source (null = unknown view: ignored) and
 * the fallback title (page title) used when the page sets no metadata.
 * The integrator should additionally check `event.senderFrame === wc.mainFrame`
 * inside `resolve` if it has the WebContents at hand.
 */
export function registerMediaIpc(
  ipc: IpcOnLike,
  hub: NowPlayingHub,
  resolve: (webContentsId: number) => { source: MediaSource; title: string } | null,
): void {
  ipc.on(MEDIA_STATE_CHANNEL, (event, payload) => {
    const r = resolve(event.sender.id)
    if (r) hub.report(r.source, payload, r.title)
  })
}
