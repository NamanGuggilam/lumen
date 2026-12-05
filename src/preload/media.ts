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
 * - Two-finger swipe back/forward: a PASSIVE wheel listener runs the gesture model (src/shared/navSwipe.ts) and
 *   sends only {progress | end} on ONE channel (lumen:nav-swipe). It never blocks or changes the page's scrolling.
 * - Built-in passwords (./autofill.ts): sign-in field focus / submit / fill on lumen:pw-* (see that file).
 */
import { contextBridge, ipcRenderer } from 'electron'
import { MEDIA_ACTIONS, MEDIA_CONTROL_CHANNEL, MEDIA_DEBOUNCE_MS, MEDIA_POLL_MS, MEDIA_STATE_CHANNEL } from '../shared/mediaConstants'
import { EMPTY_STATE, sameMediaState, shapeMediaState, type MediaState } from '../main/media/shape'
import { siteButtonSelector } from '../shared/mediaSiteButtons'
import { createNavSwipe, NAV_SWIPE_CHANNEL, type NavDir, type NavSwipeMsg } from '../shared/navSwipe'
import { SPACE_SWIPE } from '../shared/spaceSwipe'
import './autofill'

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
  // Sites whose audio is not in the page (Spotify, YouTube Music): press the site's own player button.
  const selector = siteButtonSelector(location.hostname, action as 'play' | 'pause' | 'next' | 'previous')
  const button = selector ? document.querySelector<HTMLElement>(selector) : null
  if (button) {
    // Play / pause share one toggle: skip it when the page's own elements already say it is in that state.
    const already = (action === 'pause' && all.length > 0 && playing.length === 0) || (action === 'play' && playing.length > 0)
    if (!already) button.click()
    schedule()
    return
  }
  if (action === 'pause') {
    for (const el of playing) el.pause()
  } else if (action === 'play') {
    const target = lastActive && lastActive.isConnected ? lastActive : all.find((el) => el.paused)
    void target?.play().catch(() => {})
  } else if (action === 'previous') {
    // 'previous' without a known site shortcut: restart the current item (what most players do first).
    const el = playing[0] ?? (lastActive && lastActive.isConnected ? lastActive : undefined)
    if (el) el.currentTime = 0
  } else {
    // 'next' without a known site shortcut: finish the current item so the site advances itself.
    const el = playing[0]
    if (el && Number.isFinite(el.duration) && el.duration > 0) el.currentTime = el.duration
  }
  schedule()
})

// ── two-finger swipe back / forward ──────────────────────────────────────────

const SCROLLS = /(auto|scroll|overlay)/
/** Would a horizontal wheel at `target` scroll something (an element or the page) in that direction? */
function canScrollX(target: EventTarget | null, dir: NavDir): boolean {
  const room = (el: Element) => (dir === 'back' ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && SCROLLS.test(getComputedStyle(el).overflowX) && room(el)) return true
  }
  const root = document.scrollingElement
  return !!root && root.scrollWidth > root.clientWidth + 1 && getComputedStyle(root).overflowX !== 'hidden' && room(root)
}

const nav = createNavSwipe()
let navIdle: ReturnType<typeof setTimeout> | null = null
const sendNav = (m: NavSwipeMsg | null) => {
  if (m) ipcRenderer.send(NAV_SWIPE_CHANNEL, m)
}
window.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.deltaMode !== 0) return // pinch-zoom, or a mouse wheel (lines/pages): not a trackpad swipe
    sendNav(nav.push(e.deltaX, e.deltaY, e.timeStamp, (dir) => e.defaultPrevented || canScrollX(e.target, dir)))
    if (navIdle !== null) clearTimeout(navIdle)
    navIdle = setTimeout(() => {
      navIdle = null
      sendNav(nav.flush())
    }, SPACE_SWIPE.idleMs + 10)
  },
  { passive: true },
)
