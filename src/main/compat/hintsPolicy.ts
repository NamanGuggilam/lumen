/**
 * Request-side Chrome client hints for every web request (pure, unit-tested).
 *
 * Electron fills navigator.userAgentData natively (see uaOverride.ts) but on the network side it
 * sends no Sec-CH-UA* on navigations, a non-Chrome brand list on browser-initiated requests, and it
 * never implements Accept-CH. This module makes every request match the JS side:
 *  - low-entropy hints (Sec-CH-UA, -Mobile, -Platform) on every http(s) request, always;
 *  - high-entropy hints only where a site asked: an Accept-CH header on a top-level navigation
 *    response from a potentially trustworthy origin, remembered per origin, and sent to that same
 *    origin (Chrome's default delegation is same-origin only).
 * All values come from chromeHintHeaders(hints), the same payload the JS side is built from.
 */
import type { UaDataPayload } from '../../shared/googleIdentity'
import { chromeHintHeaders, LOW_ENTROPY_HINTS } from './clientHints'

/** High-entropy UA hints a site may request with Accept-CH (lower case). */
export const HIGH_ENTROPY_HINTS = [
  'sec-ch-ua-full-version-list',
  'sec-ch-ua-full-version',
  'sec-ch-ua-platform-version',
  'sec-ch-ua-arch',
  'sec-ch-ua-bitness',
  'sec-ch-ua-model',
  'sec-ch-ua-wow64',
] as const
const HIGH = new Set<string>(HIGH_ENTROPY_HINTS)

/** "Sec-CH-UA-Arch, sec-ch-ua-model, Viewport-Width" -> the UA high-entropy hints we model, lower case. */
export function parseAcceptCH(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '')
  const out = new Set<string>()
  for (const part of raw.split(',')) {
    const h = part.trim().toLowerCase()
    if (HIGH.has(h)) out.add(h)
  }
  return [...out]
}

export function originOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null
  } catch {
    return null
  }
}

/** Secure contexts only: https, or http on localhost / loopback (what Chrome treats as potentially trustworthy). */
export function isPotentiallyTrustworthy(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return true
    if (u.protocol !== 'http:') return false
    const h = u.hostname
    return h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(h)
  } catch {
    return false
  }
}

/** Accept-CH opt-ins per origin, per session. Like Chrome, they persist (for persistent Spaces only). */
export class AcceptChStore {
  private readonly byOrigin: Map<string, string[]>

  constructor(
    initial: Record<string, string[]> | null = null,
    /** Called with the full map after an opt-in changes (never for an unchanged one). */
    private readonly onChange: ((all: Record<string, string[]>) => void) | null = null,
  ) {
    this.byOrigin = new Map()
    for (const [origin, hints] of Object.entries(initial ?? {})) {
      const clean = Array.isArray(hints) ? parseAcceptCH(hints.join(',')) : []
      if (originOf(origin) === origin && clean.length) this.byOrigin.set(origin, clean)
    }
  }

  toJSON(): Record<string, string[]> {
    return Object.fromEntries(this.byOrigin)
  }

  /** A top-level navigation response. Accept-CH replaces the origin's previous opt-in (as in Chrome). */
  recordResponse(url: string, headers: Record<string, string | string[]> | undefined): void {
    if (!isPotentiallyTrustworthy(url)) return
    const origin = originOf(url)
    if (!origin || !headers) return
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'accept-ch')
    if (key === undefined) return
    const hints = parseAcceptCH(headers[key])
    const prev = this.byOrigin.get(origin)
    if (hints.length) {
      if (prev && prev.join() === hints.join()) return
      this.byOrigin.set(origin, hints)
    } else {
      if (!prev) return
      this.byOrigin.delete(origin)
    }
    this.onChange?.(this.toJSON())
  }

  /**
   * High-entropy hints for a request: the top-level page's origin must have opted in, and the request
   * must go to that same origin (navigations to an opted-in origin count as same-origin).
   */
  forRequest(requestUrl: string, topLevelUrl: string | null, isMainFrame: boolean): string[] {
    const reqOrigin = originOf(requestUrl)
    if (!reqOrigin || !isPotentiallyTrustworthy(requestUrl)) return []
    const topOrigin = isMainFrame ? reqOrigin : topLevelUrl ? originOf(topLevelUrl) : null
    if (!topOrigin || topOrigin !== reqOrigin) return []
    return this.byOrigin.get(topOrigin) ?? []
  }

  clear(): void {
    if (!this.byOrigin.size) return
    this.byOrigin.clear()
    this.onChange?.({})
  }
}

/**
 * Replace whatever Sec-CH-UA* headers Chromium put on the request with the canonical Chrome set:
 * low-entropy always, plus the requested high-entropy hints. Other headers are untouched. http(s) only.
 */
export function withChromeHints(headers: Record<string, string>, url: string, hints: UaDataPayload, requested: readonly string[]): Record<string, string> {
  if (!originOf(url)) return headers
  const all = chromeHintHeaders(hints)
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) if (!k.toLowerCase().startsWith('sec-ch-ua')) out[k] = v
  for (const k of LOW_ENTROPY_HINTS) out[k] = all[k]!
  for (const k of requested) if (all[k] !== undefined) out[k] = all[k]!
  return out
}
