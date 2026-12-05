import type { MediaAction } from '../../shared/panels'
import { hasSiteButtons } from '../../shared/mediaSiteButtons'

/** A key press delivered with webContents.sendInputEvent (trusted input, no script injection). */
export interface KeyPress {
  keyCode: string
  modifiers?: Array<'shift' | 'control' | 'alt' | 'meta'>
}

/**
 * Per-site "next track" shortcuts, taken from each site's published shortcuts:
 *  - YouTube Music: Shift+N (support.google.com/youtubemusic cheat sheet)
 *  - Spotify web: Ctrl+Right (Cmd+Right on macOS) (support.spotify.com/keyboard-shortcuts)
 *  - Apple Music: Ctrl+Right on Windows app; web player UNVERIFIED
 * SoundCloud documents no next-track shortcut. All are UNVERIFIED in Lumen itself
 * (they need a signed-in account); see the report.
 */
export function siteNextKeys(url: string, platform: string): KeyPress[] | null {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return null
  }
  const mod = platform === 'darwin' ? 'meta' : 'control'
  if (host === 'music.youtube.com') return [{ keyCode: 'N', modifiers: ['shift'] }]
  if (host === 'open.spotify.com') return [{ keyCode: 'Right', modifiers: [mod] }]
  if (host === 'music.apple.com') return [{ keyCode: 'Right', modifiers: [mod] }]
  return null
}

/**
 * Per-site "previous track" shortcuts (same sources as siteNextKeys): YouTube Music Shift+P, Spotify web
 * Cmd/Ctrl+Left. Apple Music web UNVERIFIED.
 */
export function sitePrevKeys(url: string, platform: string): KeyPress[] | null {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return null
  }
  const mod = platform === 'darwin' ? 'meta' : 'control'
  if (host === 'music.youtube.com') return [{ keyCode: 'P', modifiers: ['shift'] }]
  if (host === 'open.spotify.com') return [{ keyCode: 'Left', modifiers: [mod] }]
  if (host === 'music.apple.com') return [{ keyCode: 'Left', modifiers: [mod] }]
  return null
}

/** What can act on a page without injecting into its main world. */
export interface MediaTarget {
  url(): string
  /** Message to the media preload (DOM-only actions). */
  sendControl(action: MediaAction): void
  /** Trusted key press into the page. */
  sendKey(key: KeyPress): void
}

/**
 * play/pause: preload acts on <audio>/<video> only.
 * next: the site's own documented shortcut if known; otherwise the preload's
 * fallback (seek the playing element to its end so the site advances itself).
 */
export function controlMedia(target: MediaTarget, action: MediaAction, platform: string): void {
  // Play / pause, and every action on a site with known player buttons (the preload clicks the site's own button:
  // it works while the panel is hidden, where a key press may not arrive).
  if ((action !== 'next' && action !== 'previous') || hasSiteButtons(target.url())) return target.sendControl(action)
  const keys = action === 'next' ? siteNextKeys(target.url(), platform) : sitePrevKeys(target.url(), platform)
  if (keys) for (const k of keys) target.sendKey(k)
  else target.sendControl(action)
}
