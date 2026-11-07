/**
 * Layout constants shared by main (window geometry) and the renderers.
 * `SPACE_RAIL_PX` is mirrored by the CSS token `--rail-width` in src/renderer/src/styles/tokens.css;
 * tests/unit/layoutTokens.test.ts keeps the two equal.
 */

/** Width of the Space rail (the narrow column of Space icons beside the tab column). */
export const SPACE_RAIL_PX = 48

/**
 * While a context menu is open in the floating sidebar, its overlay view widens by this much toward the page so a
 * submenu ("Move to Space") can open to the right instead of off the window's edge. The card itself keeps its width.
 */
export const MENU_ROOM_PX = 280
