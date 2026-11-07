/**
 * Layout constants shared by main (window geometry) and the renderers.
 * `SPACE_RAIL_PX` is mirrored by the CSS token `--rail-width` in src/renderer/src/styles/tokens.css;
 * tests/unit/layoutTokens.test.ts keeps the two equal.
 */

/** Width of the Space rail (the narrow column of Space icons beside the tab column). */
export const SPACE_RAIL_PX = 48

/**
 * The cursor this far past the window's left/right edge (on the desktop beside it) still counts as "at that edge":
 * a quick flick toward the sidebar overshoots a window that doesn't touch the screen edge, often with no pointer
 * sample inside the edge zone on the way out.
 */
export const EDGE_OVERSHOOT_PX = 24
