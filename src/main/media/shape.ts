/**
 * Pure payload shaping for the media preload. No imports from electron or zod so it
 * bundles into the sandboxed preload and is unit-testable.
 */
import { MEDIA_LIMITS } from '../../shared/mediaConstants'

export type PlaybackState = 'playing' | 'paused' | 'none'

/** The only fields that ever leave the page's process. */
export interface MediaState {
  title: string
  artist: string
  album: string
  artworkUrl: string
  playbackState: PlaybackState
}

/** Structural subset of navigator.mediaSession (what the preload reads). */
export interface RawMediaSession {
  metadata: {
    title?: unknown
    artist?: unknown
    album?: unknown
    artwork?: ReadonlyArray<{ src?: unknown }> | null
  } | null
  playbackState?: unknown
}

export const EMPTY_STATE: MediaState = { title: '', artist: '', album: '', artworkUrl: '', playbackState: 'none' }

export function cap(value: unknown, max: number = MEDIA_LIMITS.text): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** http(s) only, capped; anything else (javascript:, data:, blob:, garbage) becomes ''. */
export function safeArtwork(src: unknown): string {
  if (typeof src !== 'string' || src.length > MEDIA_LIMITS.url) return ''
  try {
    const u = new URL(src)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : ''
  } catch {
    return ''
  }
}

export function shapeMediaState(session: RawMediaSession | null | undefined, anyElementPlaying: boolean): MediaState {
  const md = session?.metadata ?? null
  const reported = session?.playbackState
  let playbackState: PlaybackState = reported === 'playing' || reported === 'paused' ? reported : 'none'
  // Fill the gap: sites that never set playbackState but have a playing <audio>/<video>.
  if (playbackState === 'none' && anyElementPlaying) playbackState = 'playing'

  let artworkUrl = ''
  const art = md?.artwork
  if (art && typeof art.length === 'number' && art.length > 0) artworkUrl = safeArtwork(art[0]?.src)

  return {
    title: cap(md?.title),
    artist: cap(md?.artist),
    album: cap(md?.album),
    artworkUrl,
    playbackState,
  }
}

export function sameMediaState(a: MediaState, b: MediaState): boolean {
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.artworkUrl === b.artworkUrl &&
    a.playbackState === b.playbackState
  )
}
