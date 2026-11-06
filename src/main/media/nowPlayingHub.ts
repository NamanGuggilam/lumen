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

    // Nothing playing, nothing to show.
    if (r.playbackState === 'none' && !r.title) {
      this.entries.delete(key)
      this.emit()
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
    const prev = this.entries.get(key)
    const wasPlaying = prev?.np.playbackState === 'playing'
    const isPlaying = np.playbackState === 'playing'
    const touched = !prev || wasPlaying !== isPlaying ? ++this.seq : prev.touched
    this.entries.set(key, { np, touched })
    this.emit()
    return true
  }

  /** The view closed (or navigated away). */
  remove(source: MediaSource): void {
    if (this.entries.delete(keyOf(source))) this.emit()
  }

  removeWhere(pred: (s: MediaSource) => boolean): void {
    let changed = false
    for (const [k, e] of this.entries) {
      if (pred(e.np.source)) {
        this.entries.delete(k)
        changed = true
      }
    }
    if (changed) this.emit()
  }

  current(): NowPlaying | null {
    let best: Entry | null = null
    for (const e of this.entries.values()) {
      if (!best) best = e
      else {
        const a = e.np.playbackState === 'playing'
        const b = best.np.playbackState === 'playing'
        if (a !== b ? a : e.touched > best.touched) best = e
      }
    }
    return best?.np ?? null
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
