import { useState } from 'react'
import { SplitFrames } from '../../chrome/split/SplitFrames'
import { DropZones } from '../../overlay/DropZones'

const content = { x: 8, y: 8, width: 640, height: 200 }
const gap = 8
const rect = (i: number, n: number) => {
  const w = Math.floor((content.width - gap * (n - 1)) / n)
  return { x: content.x + i * (w + gap), y: content.y, width: w, height: content.height }
}
const ids = ['a', 'b', 'c']

/** Split screen: three page cards with hover controls and gutters, and the drag-to-edge drop zones. */
export function SplitSection() {
  const [side, setSide] = useState<'left' | 'right' | null>('right')
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div className="shell" style={{ position: 'relative', width: 656, height: 216 }}>
        <div className="window-glass" />
        <SplitFrames
          panes={ids.map((id, i) => ({ id, rect: rect(i, 3) }))}
          focusedId="b"
          onResize={() => {}}
          onSwap={() => {}}
          onClose={() => {}}
          renderPane={(id) => (
            <div className="card-message">
              <span className="caps">Pane {id.toUpperCase()}</span>
            </div>
          )}
        />
      </div>
      <div
        className="shell"
        style={{ position: 'relative', width: 656, height: 216 }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - r.left
          setSide(x < 140 ? 'left' : x > 516 ? 'right' : null)
        }}
      >
        <div className="window-glass" />
        <div className="page-card" style={{ position: 'absolute', left: 8, top: 8, width: 640, height: 200 }} />
        <DropZones active={side} contentRect={content} />
      </div>
    </div>
  )
}
