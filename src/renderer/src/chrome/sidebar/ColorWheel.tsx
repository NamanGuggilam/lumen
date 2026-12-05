/**
 * Colour wheel (like Arc's theme picker): hue around the wheel, vividness from the centre out. Drag the dot, or use
 * the arrow keys (left / right turn the hue, up / down change vividness). Presentational.
 */
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { offsetOf, pointFromOffset, wheelColor, wheelPointOf } from '../../../../shared/colorWheel'

const HUE_STEP = 6
const SAT_STEP = 0.05

export function ColorWheel({ value, onChange, onCommit }: { value: string; onChange(hex: string): void; onCommit?(hex: string): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const point = wheelPointOf(value)
  const knob = offsetOf(point)
  const pickAt = (clientX: number, clientY: number): string => {
    const r = ref.current!.getBoundingClientRect()
    const radius = r.width / 2
    return wheelColor(pointFromOffset((clientX - r.left - radius) / radius, (clientY - r.top - radius) / radius))
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    ref.current?.focus()
    onChange(pickAt(e.clientX, e.clientY))
    const move = (ev: PointerEvent) => onChange(pickAt(ev.clientX, ev.clientY))
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      onCommit?.(pickAt(ev.clientX, ev.clientY))
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' ? [HUE_STEP, 0] : e.key === 'ArrowLeft' ? [-HUE_STEP, 0] : e.key === 'ArrowUp' ? [0, SAT_STEP] : e.key === 'ArrowDown' ? [0, -SAT_STEP] : null
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    const next = wheelColor({ hue: (point.hue + d[0]! + 360) % 360, saturation: Math.min(1, Math.max(0, point.saturation + d[1]!)) })
    onChange(next)
    onCommit?.(next)
  }
  return (
    <div
      ref={ref}
      className="sb-wheel"
      role="slider"
      tabIndex={0}
      aria-label="Colour wheel"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(point.hue)}
      aria-valuetext={`${value}, hue ${Math.round(point.hue)} degrees, ${Math.round(point.saturation * 100)}% vivid`}
      data-testid="color-wheel"
      onPointerDown={down}
      onKeyDown={key}
    >
      <span className="sb-wheel-knob" style={{ '--kx': knob.dx, '--ky': knob.dy, '--swatch': value } as CSSProperties} />
    </div>
  )
}
