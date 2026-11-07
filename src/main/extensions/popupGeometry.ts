import type { Rect } from '../../shared/ipc'

/** Chrome caps extension popups at 800x600; below the minimum they would be unusable. */
export const POPUP_MIN = { width: 120, height: 60 }
export const POPUP_MAX = { width: 800, height: 600 }
/** Gap between the clicked icon and the card, and the margin kept to the window edge. */
export const POPUP_GAP = 8
export const POPUP_MARGIN = 8

export interface Size {
  width: number
  height: number
}

export function clampPopupSize(s: Size): Size {
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)))
  return { width: c(s.width, POPUP_MIN.width, POPUP_MAX.width), height: c(s.height, POPUP_MIN.height, POPUP_MAX.height) }
}

/**
 * Card rect (window coordinates): under the anchor, left edges aligned, kept inside the window.
 * Flips above the anchor when there is no room below and more room above.
 */
export function popupRect(anchor: Rect, size: Size, win: Size): Rect {
  const s = clampPopupSize(size)
  const width = Math.min(s.width, Math.max(0, win.width - 2 * POPUP_MARGIN))
  const x = Math.max(POPUP_MARGIN, Math.min(Math.round(anchor.x), win.width - POPUP_MARGIN - width))
  const below = anchor.y + anchor.height + POPUP_GAP
  const roomBelow = win.height - POPUP_MARGIN - below
  const roomAbove = anchor.y - POPUP_GAP - POPUP_MARGIN
  if (s.height <= roomBelow || roomBelow >= roomAbove) {
    const height = Math.max(0, Math.min(s.height, roomBelow))
    return { x, y: Math.round(below), width, height }
  }
  const height = Math.min(s.height, roomAbove)
  return { x, y: Math.round(anchor.y - POPUP_GAP - height), width, height }
}
