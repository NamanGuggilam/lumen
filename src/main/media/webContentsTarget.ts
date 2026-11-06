import type { WebContents } from 'electron'
import { MEDIA_CONTROL_CHANNEL } from '../../shared/panels'
import type { MediaTarget } from './nextTrack'

/** Adapts a tab/panel WebContents to MediaTarget. Use with controlMedia(target, action, process.platform). */
export function webContentsTarget(wc: WebContents): MediaTarget {
  return {
    url: () => wc.getURL(),
    sendControl: (action) => {
      if (!wc.isDestroyed()) wc.send(MEDIA_CONTROL_CHANNEL, action)
    },
    sendKey: (k) => {
      if (wc.isDestroyed()) return
      const modifiers = k.modifiers ?? []
      wc.sendInputEvent({ type: 'keyDown', keyCode: k.keyCode, modifiers })
      wc.sendInputEvent({ type: 'keyUp', keyCode: k.keyCode, modifiers })
    },
  }
}
