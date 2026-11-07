import type { NowPlaying } from '../../../shared/model'
import { IconMusic, IconNext, IconPause, IconPlay, IconPrev } from './icons'

export interface PillProps {
  np: NowPlaying
  onToggle(): void
  onNext(): void
  onPrev(): void
  onReveal(): void
}

/** Floating Now Playing pill: artwork, title/artist, previous, play/pause, next. Click the body to reveal. */
export function NowPlayingPill({ np, onToggle, onNext, onPrev, onReveal }: PillProps) {
  const playing = np.playbackState === 'playing'
  return (
    <div className="pn-pill">
      <button className="pn-pill-body" onClick={onReveal} title="Show">
        <span className="pn-art">
          {np.artworkUrl ? <img src={np.artworkUrl} alt="" /> : <IconMusic />}
        </span>
        <span className="pn-meta">
          <span className="pn-title">{np.title || 'Playing'}</span>
          {np.artist && <span className="pn-artist">{np.artist}</span>}
        </span>
      </button>
      <button className="icon-btn" onClick={onPrev} aria-label="Previous track">
        <IconPrev />
      </button>
      <button className="icon-btn" onClick={onToggle} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button className="icon-btn" onClick={onNext} aria-label="Next track">
        <IconNext />
      </button>
    </div>
  )
}
