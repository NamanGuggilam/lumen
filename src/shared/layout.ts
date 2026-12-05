/**
 * Layout constants shared by main (window geometry) and the renderers.
 * `SPACE_RAIL_PX` is mirrored by the CSS token `--rail-width` in src/renderer/src/styles/tokens.css;
 * tests/unit/layoutTokens.test.ts keeps the two equal.
 */

/** Width of the Space rail (the narrow column of Space icons beside the tab column). */
export const SPACE_RAIL_PX = 48

/**
 * Height of the top tab bar (settings.tabs.layout = 'horizontal'), between the window's top inset and the page card.
 * Mirrored by the CSS token `--tabstrip-height` (tests/unit/layoutTokens.test.ts).
 */
export const TAB_STRIP_PX = 40

/**
 * The cursor this far past the window's left/right edge (on the desktop beside it) still counts as "at that edge":
 * a quick flick toward the sidebar overshoots a window that doesn't touch the screen edge, often with no pointer
 * sample inside the edge zone on the way out.
 */
export const EDGE_OVERSHOOT_PX = 24

/**
 * A desktop gap between the window and the screen edge up to this wide is treated as part of the edge: the cursor
 * parked against the screen edge there still opens that side's sidebar (owner's window stopped 28px short of the
 * right screen edge, so the right panel never opened).
 */
export const EDGE_SCREEN_GAP_MAX_PX = 64

/**
 * Map a cursor (window-content coordinates) that is past the window's left/right edge back onto that edge, or null
 * when it is elsewhere on the desktop. `gapLeft`/`gapRight` are the distances from the window content to the edges of
 * the display it is on: the whole gap counts when it is narrow, otherwise only EDGE_OVERSHOOT_PX.
 */
export function edgeCursor(
  x: number,
  y: number,
  width: number,
  height: number,
  gapLeft = 0,
  gapRight = 0,
): { x: number; y: number } | null {
  if (y < 0 || y > height) return null
  const reach = (gap: number) => (gap > 0 && gap <= EDGE_SCREEN_GAP_MAX_PX ? Math.max(EDGE_OVERSHOOT_PX, gap) : EDGE_OVERSHOOT_PX)
  if (x < 0) return x >= -reach(gapLeft) ? { x: 0, y } : null
  if (x > width) return x <= width + reach(gapRight) ? { x: width, y } : null
  return { x, y }
}
