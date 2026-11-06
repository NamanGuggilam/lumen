/// <reference lib="dom" />
/**
 * Media preload for tab and panel views. Runs in the preload's ISOLATED world.
 *
 * - Reads ONLY navigator.mediaSession.metadata (title/artist/album/first artwork src),
 *   navigator.mediaSession.playbackState, and whether an <audio>/<video> is playing.
 * - Sends ONLY those fields, on ONE channel, debounced and only on change.
 * - Accepts ONE message (lumen:media-control: play | pause | next) and acts ONLY on
 *   DOM media elements (the DOM is shared with the page; no main-world script runs).
 * - Exposes no API to the page (no exposeInMainWorld, nothing on `window`).
 * - ONE exception, only when location.origin is exactly https://accounts.google.com AND main says so
 *   over `lumen:identity`: contextBridge.executeInMainWorld runs the identity-only script in
 *   src/shared/googleIdentity.ts before page scripts (see CLAUDE.md). On every other origin
 *   nothing is asked and nothing is injected.
 */
import { contextBridge, ipcRenderer } from 'electron'
import { applyGoogleIdentity, GOOGLE_IDENTITY_CHANNEL, GOOGLE_IDENTITY_ORIGIN, type IdentityResponse } from '../shared/googleIdentity'
import { MEDIA_ACTIONS, MEDIA_CONTROL_CHANNEL, MEDIA_DEBOUNCE_MS, MEDIA_POLL_MS, MEDIA_STATE_CHANNEL } from '../shared/mediaConstants'
import { EMPTY_STATE, sameMediaState, shapeMediaState, type MediaState } from '../main/media/shape'

if (location.origin === GOOGLE_IDENTITY_ORIGIN) {
  try {
    const r = ipcRenderer.sendSync(GOOGLE_IDENTITY_CHANNEL) as IdentityResponse | null
    if (r && r.payload) contextBridge.executeInMainWorld({ func: applyGoogleIdentity, args: [r.payload] })
  } catch (e) {
    // never block page load on identity
    console.warn('[lumen-identity] not applied:', String(e))
  }
}

type Media = HTMLMediaElement

const elements = (): Media[] => Array.from(document.querySelectorAll<Media>('audio, video'))
const isPlaying = (el: Media): boolean =>
  !el.paused && !el.ended && !el.muted && el.volume > 0 && el.readyState > 2

let lastActive: Media | null = null
let lastSent: MediaState = EMPTY_STATE
let timer: ReturnType<typeof setTimeout> | null = null

function read(): MediaState {
  let session = null
  try {
    session = navigator.mediaSession ?? null
  } catch {
    // no media session in this context
  }
  return shapeMediaState(session, elements().some(isPlaying))
}

function flush(): void {
  timer = null
  const next = read()
  if (sameMediaState(next, lastSent)) return
  lastSent = next
  ipcRenderer.send(MEDIA_STATE_CHANNEL, next)
}

function schedule(): void {
  if (timer === null) timer = setTimeout(flush, MEDIA_DEBOUNCE_MS)
}

// Media events don't bubble; capture on window sees them for every element.
for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata']) {
  window.addEventListener(
    ev,
    (e) => {
      if (e.target instanceof HTMLMediaElement && (ev === 'play' || ev === 'playing')) lastActive = e.target
      schedule()
    },
    true,
  )
}
// metadata has no change event; poll cheaply.
setInterval(schedule, MEDIA_POLL_MS)
window.addEventListener('pagehide', () => {
  if (timer !== null) clearTimeout(timer)
  timer = null
  if (!sameMediaState(lastSent, EMPTY_STATE)) {
    lastSent = EMPTY_STATE
    ipcRenderer.send(MEDIA_STATE_CHANNEL, EMPTY_STATE)
  }
})

ipcRenderer.on(MEDIA_CONTROL_CHANNEL, (_e, action: unknown) => {
  if (typeof action !== 'string' || !(MEDIA_ACTIONS as readonly string[]).includes(action)) return
  const all = elements()
  const playing = all.filter(isPlaying)
  if (action === 'pause') {
    for (const el of playing) el.pause()
  } else if (action === 'play') {
    const target = lastActive && lastActive.isConnected ? lastActive : all.find((el) => el.paused)
    void target?.play().catch(() => {})
  } else {
    // 'next' without a known site shortcut: finish the current item so the site advances itself.
    const el = playing[0]
    if (el && Number.isFinite(el.duration) && el.duration > 0) el.currentTime = el.duration
  }
  schedule()
})
