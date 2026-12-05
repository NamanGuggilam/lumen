/**
 * The player buttons of music sites whose audio the media preload cannot reach.
 *
 * Spotify and YouTube Music play through an audio element that is not in the page, so pausing "the page's media
 * elements" does nothing there. For these sites Lumen clicks the site's own button instead (from the preload's
 * isolated world: it shares the DOM, nothing is injected into the page). Dependency-free: bundled into the preload.
 *
 * UNVERIFIED against the live sites from tests (they need a signed-in account): selectors are the sites' current
 * test ids / element ids and may need updating when a site changes its player bar.
 */
export type SiteMediaAction = 'play' | 'pause' | 'next' | 'previous'

const TOGGLE = 0
const NEXT = 1
const PREVIOUS = 2

const SITES: Record<string, readonly [toggle: string, next: string, previous: string]> = {
  'open.spotify.com': ['[data-testid="control-button-playpause"]', '[data-testid="control-button-skip-forward"]', '[data-testid="control-button-skip-back"]'],
  'music.youtube.com': ['ytmusic-player-bar #play-pause-button', 'ytmusic-player-bar .next-button', 'ytmusic-player-bar .previous-button'],
}

/** True when Lumen drives this site through its own player buttons. */
export function hasSiteButtons(url: string): boolean {
  try {
    return new URL(url).hostname in SITES
  } catch {
    return false
  }
}

/** CSS selector of the site's button for an action (play and pause share the toggle), or null for other sites. */
export function siteButtonSelector(hostname: string, action: SiteMediaAction): string | null {
  const s = SITES[hostname]
  if (!s) return null
  return action === 'next' ? s[NEXT] : action === 'previous' ? s[PREVIOUS] : s[TOGGLE]
}
