import './DropZones.css'

export interface DropZonesProps {
  /** Zone under the pointer during a sidebar tab drag. */
  active: 'left' | 'right' | null
  /** Page area in overlay (window) coordinates. */
  contentRect: { x: number; y: number; width: number; height: number }
  /** Width of each zone as a fraction of the page area; must match main's EDGE_FRACTION. */
  edgeFraction?: number
}

/** Pointer-transparent highlight of the left/right split drop zones, shown while dragging a tab. */
export function DropZones({ active, contentRect, edgeFraction = 0.2 }: DropZonesProps) {
  const w = Math.round(contentRect.width * edgeFraction)
  const zone = (side: 'left' | 'right') => (
    <div
      className="dropzone"
      data-side={side}
      data-active={active === side ? 'true' : undefined}
      style={{
        top: contentRect.y,
        height: contentRect.height,
        width: w,
        left: side === 'left' ? contentRect.x : contentRect.x + contentRect.width - w,
      }}
    />
  )
  return (
    <div className="dropzones" aria-hidden>
      {zone('left')}
      {zone('right')}
    </div>
  )
}
