import { z } from 'zod'
import type { ID, NowPlaying } from '../../shared/model'
import { MEDIA_LIMITS } from '../../shared/panels'

export type MediaSource = NowPlaying['source']

const text = z
  .string()
  .transform((s) => s.trim().slice(0, MEDIA_LIMITS.text))
  .optional()
  .catch(undefined)

/** URL-only artwork (http/https); anything else is dropped rather than failing the report. */
const artwork = z
  .string()
  .max(MEDIA_LIMITS.url)
  .refine((s) => {
    try {
      const p = new URL(s).protocol
      return p === 'https:' || p === 'http:'
    } catch {
      return false
    }
  })
  .optional()
  .catch(undefined)

/** What the media preload sends over `lumen:media-state`. Unknown keys are stripped. */
export const MediaReportSchema = z.object({
  title: text,
  artist: text,
  album: text,
  artworkUrl: artwork,
  playbackState: z.enum(['playing', 'paused', 'none']),
})
export type MediaReport = z.infer<typeof MediaReportSchema>

interface Entry {
  np: NowPlaying
  /** Bumped when the source starts or stops playing; larger = more recent. */
  touched: number
}

const keyOf = (s: MediaSource) => `${s.kind}:${s.id}`

/**
 * Aggregates media reports from many views into one NowPlaying.
 * Rule: the most recently started playing source wins; if nothing is playing,
 * the most recently active paused source stays; closed views disappear.
 */
export class NowPlayingHub {
  private readonly entries = new Map<string, Entry>()
  /**
   * Views Chromium says are making sound. Some players (Spotify web) play through an <audio> element that isn't in
   * the DOM and never set mediaSession.playbackState, so the preload sees nothing playing; audibility fills that in.
   */
  private readonly audible = new Map<string, { source: MediaSource; title: string }>()
  /** The page's own last report per view, before the audible fill-in. */
  private readonly reported = new Map<string, NowPlaying>()
  private seq = 0
  private last: NowPlaying | null = null
  private readonly listeners = new Set<(np: NowPlaying | null) => void>()

  /** Returns false if the payload was invalid (ignored). */
  report(source: MediaSource, raw: unknown, fallbackTitle = ''): boolean {
    const parsed = MediaReportSchema.safeParse(raw)
    if (!parsed.success) return false
    const r = parsed.data
    const key = keyOf(source)
    const title = r.title || fallbackTitle.trim().slice(0, MEDIA_LIMITS.text)

    // Nothing playing, nothing to show (unless it is audibly playing; see `audible`).
    if (r.playbackState === 'none' && !r.title) {
      this.reported.delete(key)
      this.apply(key)
      return true
    }

    const np: NowPlaying = {
      source: { kind: source.kind, id: source.id },
      title,
      playbackState: r.playbackState,
      ...(r.artist ? { artist: r.artist } : {}),
      ...(r.album ? { album: r.album } : {}),
      ...(r.artworkUrl ? { artworkUrl: r.artworkUrl } : {}),
    }
    this.reported.set(key, np)
    this.apply(key)
    return true
  }

  /** Chromium's audible state for a view (webContents 'audio-state-changed'). */
  setAudible(source: MediaSource, audible: boolean, fallbackTitle = ''): void {
    const key = keyOf(source)
    if (audible) this.audible.set(key, { source: { kind: source.kind, id: source.id }, title: fallbackTitle.trim().slice(0, MEDIA_LIMITS.text) })
    else if (!this.audible.delete(key)) return
    this.apply(key)
  }

  /** Merge the page's report with audibility into the entry for `key`. */
  private apply(key: string): void {
    const rep = this.reported.get(key)
    const aud = this.audible.get(key)
    let np: NowPlaying | null = rep ?? null
    if (aud) np = rep ? { ...rep, playbackState: 'playing' } : { source: aud.source, title: aud.title || 'Playing', playbackState: 'playing' }
    if (!np) {
      if (this.entries.delete(key)) this.emit()
      return
    }
    const prev = this.entries.get(key)
    const wasPlaying = prev?.np.playbackState === 'playing'
    const isPlaying = np.playbackState === 'playing'
    const touched = !prev || wasPlaying !== isPlaying ? ++this.seq : prev.touched
    this.entries.set(key, { np, touched })
    this.emit()
  }

  /** The view closed (or navigated away). */
  remove(source: MediaSource): void {
    const key = keyOf(source)
    this.reported.delete(key)
    this.audible.delete(key)
    if (this.entries.delete(key)) this.emit()
  }

  removeWhere(pred: (s: MediaSource) => boolean): void {
    let changed = false
    for (const [k, e] of this.entries) {
      if (pred(e.np.source)) {
        this.entries.delete(k)
        this.reported.delete(k)
        this.audible.delete(k)
        changed = true
      }
    }
    if (changed) this.emit()
  }

  /** What's playing (playing beats paused, then most recent). `kind` limits it to tabs or right-panel panels. */
  current(kind?: MediaSource['kind']): NowPlaying | null {
    let best: Entry | null = null
    for (const e of this.entries.values()) {
      if (kind && e.np.source.kind !== kind) continue
      if (!best) best = e
      else {
        const a = e.np.playbackState === 'playing'
        const b = best.np.playbackState === 'playing'
        if (a !== b ? a : e.touched > best.touched) best = e
      }
    }
    return best?.np ?? null
  }

  /** What one view is playing or has paused (null when it reported nothing). */
  of(source: MediaSource): NowPlaying | null {
    return this.entries.get(keyOf(source))?.np ?? null
  }

  has(id: ID, kind: MediaSource['kind']): boolean {
    return this.entries.has(keyOf({ kind, id }))
  }

  subscribe(cb: (np: NowPlaying | null) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit(): void {
    const cur = this.current()
    if (JSON.stringify(cur) === JSON.stringify(this.last)) return
    this.last = cur
    for (const l of this.listeners) l(cur)
  }
}
