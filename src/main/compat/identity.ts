/**
 * Main-side authority for the Google sign-in identity script (pure, unit-tested).
 * The preload asks over `lumen:identity`; this decides whether anything is injected and what.
 */
import { isGoogleIdentityUrl, type IdentityResponse, type UaDataPayload } from '../../shared/googleIdentity'
import { firefoxUserAgent, reduceChromeUA, type GoogleSignInMode } from './userAgent'

export interface IdentityInput {
  /** URL of the frame that asked (event.senderFrame.url). */
  frameUrl: string
  compat: boolean
  mode: GoogleSignInMode
  chromeUA: string
  hints: UaDataPayload
  platform: string
  /**
   * The asking WebContents already carries the native Chrome identity (uaOverride.ts). Chrome mode then
   * injects nothing: the native NavigatorUAData is already exactly right, and a JS imitation would be a tell.
   */
  nativeChrome?: boolean
}

const NAV_PLATFORM: Record<string, string> = { darwin: 'MacIntel', win32: 'Win32', linux: 'Linux x86_64' }
const FF_APP_VERSION: Record<string, string> = { darwin: '5.0 (Macintosh)', win32: '5.0 (Windows)', linux: '5.0 (X11)' }

export function resolveIdentity(i: IdentityInput): IdentityResponse | null {
  if (!i.compat || !isGoogleIdentityUrl(i.frameUrl)) return null
  const platform = NAV_PLATFORM[i.platform] ?? 'Linux x86_64'
  if (i.mode === 'firefox') {
    return {
      mode: 'firefox',
      payload: {
        userAgent: firefoxUserAgent(i.platform),
        appVersion: FF_APP_VERSION[i.platform] ?? '5.0 (X11)',
        platform,
        vendor: '',
        uaData: null,
        hideChrome: true,
      },
    }
  }
  if (i.nativeChrome) return null
  const chromeUA = reduceChromeUA(i.chromeUA)
  return {
    mode: 'chrome',
    payload: {
      userAgent: chromeUA,
      appVersion: chromeUA.replace(/^Mozilla\//, ''),
      platform,
      vendor: 'Google Inc.',
      uaData: i.hints,
      hideChrome: false,
    },
  }
}
