import { PeekFrame } from '../../overlay/peek/PeekFrame'

const noop = () => {}
const fav = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(210 35% 52%)"/></svg>`)}`

const stage = { position: 'relative', width: 656, height: 300, overflow: 'hidden' } as const
const barRect = { x: 64, y: 28, width: 528, height: 40 }
const cardRect = { x: 64, y: 76, width: 528, height: 196 }

/** Peek: scrim, soft card shadow and the control bar. The native page card is stood in for by a plain surface. */
export function PeekSection() {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div className="shell" style={stage}>
        <div className="window-glass" />
        <PeekFrame
          title="Kerr metric — Wikipedia"
          url="https://en.wikipedia.org/wiki/Kerr_metric"
          faviconUrl={fav}
          cardRect={cardRect}
          barRect={barRect}
          onExpand={noop}
          onSplit={noop}
          onClose={noop}
        />
        <div
          className="card-message"
          style={{
            position: 'absolute',
            left: cardRect.x,
            top: cardRect.y,
            width: cardRect.width,
            height: cardRect.height,
            borderRadius: 'var(--radius-dialog)',
            background: 'var(--surface)',
          }}
        >
          <span className="caps">Live page</span>
        </div>
      </div>
    </div>
  )
}
