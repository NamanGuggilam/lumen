import type { Rect } from '../../shared/ipc'

/** Peek card size relative to the page area, capped. */
export const PEEK_FRACTION = 0.78
export const PEEK_MAX_WIDTH = 1100
export const PEEK_MAX_HEIGHT = 800
/** Slim control bar above the card, and the gap between them. */
export const PEEK_BAR_HEIGHT = 40
export const PEEK_BAR_GAP = 8
/** Entry/exit scale of the native view. */
export const PEEK_ENTER_SCALE = 0.98

/**
 * The card (native view) rect. The card + gap + bar stack is centred in the page area,
 * so the bar always has room above the card.
 */
export function peekRect(content: Rect): Rect {
  const chrome = PEEK_BAR_HEIGHT + PEEK_BAR_GAP
  const width = Math.max(0, Math.min(Math.round(content.width * PEEK_FRACTION), PEEK_MAX_WIDTH))
  const stackH = Math.min(Math.round(content.height * PEEK_FRACTION), PEEK_MAX_HEIGHT + chrome)
  const height = Math.max(0, stackH - chrome)
  return {
    x: content.x + Math.round((content.width - width) / 2),
    y: content.y + Math.round((content.height - stackH) / 2) + chrome,
    width,
    height,
  }
}

/** The control bar: same width as the card, sitting above it. */
export function controlBarRect(card: Rect): Rect {
  return { x: card.x, y: card.y - PEEK_BAR_GAP - PEEK_BAR_HEIGHT, width: card.width, height: PEEK_BAR_HEIGHT }
}

/** Scale a rect about its centre (entry/exit pose). */
export function scaleRect(r: Rect, s: number): Rect {
  const width = Math.round(r.width * s)
  const height = Math.round(r.height * s)
  return { x: r.x + Math.round((r.width - width) / 2), y: r.y + Math.round((r.height - height) / 2), width, height }
}
