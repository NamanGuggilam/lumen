import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { IconClose } from '../../icons'
import './split.css'

export interface FrameRect {
  x: number
  y: number
  width: number
  height: number
}

export interface SplitFramePane {
  id: string
  /** The native page view's rect in window coordinates (what `placePanes` returns). */
  rect: FrameRect
  /** Index in the split's tab list (default: position in `panes`). */
  index?: number
  /** Grid row, 0 or 1 (default 0). */
  row?: number
}

export interface SplitFramesProps {
  /** Visible panes left to right (main computes them with `paneRects`). */
  panes: SplitFramePane[]
  /** Window coordinates of this component's positioned ancestor's top-left. Default {0,0} (full-window chrome root). */
  origin?: { x: number; y: number }
  /** Hairline width around each view (the card border): 1, or 0 when cards are off. */
  border?: number
  focusedId?: string | null
  /** Accessible names for the pane buttons. */
  labels?: Record<string, string>
  /**
   * A gutter dragged by `deltaPx` (rAF-throttled, incremental since the last call). `axis 'col'`: the gutter
   * right of tab `gutterIndex`; `axis 'row'`: the gutter between the two rows (gutterIndex 0, delta is vertical).
   */
  onResize: (gutterIndex: number, deltaPx: number, axis: 'col' | 'row') => void
  onResizeEnd?: () => void
  /** Swap this pane with its neighbour (the one to its right, or to its left for the last pane). */
  onSwap: (a: string, b: string) => void
  onClose: (id: string) => void
  /** Placeholder content for galleries; in the app the native view sits here. */
  renderPane?: (id: string) => ReactNode
}

/** Hover strip (top-right of a pane) size, for hosts that must expose it above the native view. */
export const CONTROL_STRIP = { width: 64, height: 32 } as const

function Gutter({
  index,
  axis,
  rect,
  onResize,
  onResizeEnd,
}: {
  index: number
  axis: 'col' | 'row'
  rect: FrameRect
  onResize: SplitFramesProps['onResize']
  onResizeEnd?: () => void
}) {
  const drag = useRef<{ lastX: number; pending: number; raf: number } | null>(null)

  const flush = useCallback(() => {
    const d = drag.current
    if (!d) return
    d.raf = 0
    if (d.pending !== 0) {
      const delta = d.pending
      d.pending = 0
      onResize(index, delta, axis)
    }
  }, [index, axis, onResize])

  useEffect(
    () => () => {
      if (drag.current?.raf) cancelAnimationFrame(drag.current.raf)
    },
    [],
  )

  return (
    <div
      className="split-gutter"
      data-axis={axis}
      role="separator"
      aria-orientation={axis === 'col' ? 'vertical' : 'horizontal'}
      aria-label={axis === 'col' ? 'Resize panes' : 'Resize rows'}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { lastX: axis === 'col' ? e.screenX : e.screenY, pending: 0, raf: 0 }
        e.currentTarget.dataset.dragging = 'true'
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const at = axis === 'col' ? e.screenX : e.screenY
        d.pending += at - d.lastX
        d.lastX = at
        if (!d.raf) d.raf = requestAnimationFrame(flush)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (!d) return
        if (d.raf) cancelAnimationFrame(d.raf)
        flush()
        drag.current = null
        delete e.currentTarget.dataset.dragging
        onResizeEnd?.()
      }}
      onPointerCancel={(e) => {
        drag.current = null
        delete e.currentTarget.dataset.dragging
      }}
    >
      <span className="split-gutter-line" />
    </div>
  )
}

/**
 * One page-card frame per pane (same hairline, radius and shadow as `.page-card`), plus resize gutters in the
 * gaps. The native page views sit exactly inside the frames. Native views paint above the chrome view, so the
 * hover controls (top-right strip of each pane) are only reachable if the host draws them in a layer above
 * the views: render `PaneControls` there at `controlStripRect(pane.rect)` (see report).
 */
export function SplitFrames({
  panes,
  origin = { x: 0, y: 0 },
  border = 1,
  focusedId,
  labels,
  onResize,
  onResizeEnd,
  onSwap,
  onClose,
  renderPane,
}: SplitFramesProps) {
  return (
    <div className="split-frames">
      {panes.map((p, i) => {
        const neighbour = panes[i + 1] ?? panes[i - 1]
        const name = labels?.[p.id] ?? 'pane'
        return (
          <div
            key={p.id}
            className="page-card split-frame"
            data-focused={p.id === focusedId ? 'true' : undefined}
            style={{
              left: p.rect.x - origin.x - border,
              top: p.rect.y - origin.y - border,
              width: p.rect.width + 2 * border,
              height: p.rect.height + 2 * border,
            }}
          >
            {renderPane?.(p.id)}
            <PaneControls
              name={name}
              canSwap={!!neighbour}
              onSwap={() => neighbour && onSwap(p.id, neighbour.id)}
              onClose={() => onClose(p.id)}
            />
          </div>
        )
      })}
      {panes.slice(0, -1).map((p, i) => {
        const next = panes[i + 1]
        if (!next || (next.row ?? 0) !== (p.row ?? 0)) return null
        const gx = p.rect.x + p.rect.width
        return (
          <Gutter
            key={`g-${p.id}`}
            index={p.index ?? i}
            axis="col"
            rect={{ x: gx - origin.x, y: p.rect.y - origin.y, width: next.rect.x - gx, height: p.rect.height }}
            onResize={onResize}
            onResizeEnd={onResizeEnd}
          />
        )
      })}
      {rowGutter(panes, origin, onResize, onResizeEnd)}
    </div>
  )
}

/** The horizontal gutter between the two rows, spanning the full grid width (null for a single row). */
function rowGutter(
  panes: SplitFramePane[],
  origin: { x: number; y: number },
  onResize: SplitFramesProps['onResize'],
  onResizeEnd?: () => void,
): ReactNode {
  const top = panes.filter((p) => (p.row ?? 0) === 0)
  const bottom = panes.filter((p) => p.row === 1)
  if (!top.length || !bottom.length) return null
  const y = Math.max(...top.map((p) => p.rect.y + p.rect.height))
  const y2 = Math.min(...bottom.map((p) => p.rect.y))
  const x = Math.min(...panes.map((p) => p.rect.x))
  const right = Math.max(...panes.map((p) => p.rect.x + p.rect.width))
  return (
    <Gutter
      key="g-row"
      index={0}
      axis="row"
      rect={{ x: x - origin.x, y: y - origin.y, width: right - x, height: y2 - y }}
      onResize={onResize}
      onResizeEnd={onResizeEnd}
    />
  )
}

/** Window-coordinate rect of a pane's hover-control strip (top-right corner), for hosts placing it in an overlay. */
export function controlStripRect(r: FrameRect): FrameRect {
  return { x: r.x + r.width - CONTROL_STRIP.width, y: r.y, width: CONTROL_STRIP.width, height: CONTROL_STRIP.height }
}

/** The swap and close buttons; quiet until the strip is hovered (or focused by keyboard). */
export function PaneControls({
  name,
  canSwap,
  onSwap,
  onClose,
}: {
  name: string
  canSwap: boolean
  onSwap: () => void
  onClose: () => void
}) {
  return (
    <div className="split-controls" style={{ width: CONTROL_STRIP.width, height: CONTROL_STRIP.height }}>
      {canSwap && (
        <button type="button" className="icon-btn" aria-label={`Swap ${name}`} title="Swap" onClick={onSwap}>
          <ArrowLeftRight size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden />
        </button>
      )}
      <button type="button" className="icon-btn" aria-label={`Close ${name}`} title="Close pane" onClick={onClose}>
        <IconClose />
      </button>
    </div>
  )
}
