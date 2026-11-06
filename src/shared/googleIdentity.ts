/**
 * Google sign-in identity: the ONLY code Lumen ever injects into a web page's main world.
 * Dependency-free on purpose: it is bundled into the sandboxed media preload AND serialized
 * (Function#toString) by contextBridge.executeInMainWorld, so `applyGoogleIdentity` must not
 * reference anything outside its own body.
 *
 * Scope is identity only: navigator.userAgent / appVersion / platform / vendor / userAgentData and
 * window.chrome. It never reads or writes form fields, cookies, storage or credentials, and makes
 * no network requests.
 */
export const GOOGLE_IDENTITY_CHANNEL = 'lumen:identity'
export const GOOGLE_IDENTITY_ORIGIN = 'https://accounts.google.com'

/** Strict: exactly https://accounts.google.com (no http, no subdomains, no look-alike hosts). */
export function isGoogleIdentityUrl(url: string): boolean {
  try {
    return new URL(url).origin === GOOGLE_IDENTITY_ORIGIN
  } catch {
    return false
  }
}

export interface Brand {
  brand: string
  version: string
}

export interface UaDataPayload {
  brands: Brand[]
  fullVersionList: Brand[]
  mobile: boolean
  platform: string
  platformVersion: string
  architecture: string
  bitness: string
  model: string
  uaFullVersion: string
  wow64: boolean
}

/** What main sends the preload (main is the authority; the page never sees this object). */
export interface IdentityPayload {
  userAgent: string
  appVersion: string
  platform: string
  vendor: string
  /** null = the property does not exist (Firefox). */
  uaData: UaDataPayload | null
  /** Firefox mode removes window.chrome; Chrome mode leaves it as Chromium made it. */
  hideChrome: boolean
}
export interface IdentityResponse {
  mode: 'chrome' | 'firefox'
  payload: IdentityPayload
}

/** Runs in the page's main world, before page scripts. Self-contained (see header). */
export function applyGoogleIdentity(p: IdentityPayload): void {
  const def = (obj: object, key: string, value: unknown) => {
    try {
      Object.defineProperty(obj, key, { get: () => value, configurable: true, enumerable: true })
    } catch {
      // not configurable in this build: leave it
    }
  }
  const nav = Navigator.prototype
  def(nav, 'userAgent', p.userAgent)
  def(nav, 'appVersion', p.appVersion)
  def(nav, 'platform', p.platform)
  def(nav, 'vendor', p.vendor)

  const u = p.uaData
  if (u === null) {
    // Firefox has no userAgentData.
    if (!Reflect.deleteProperty(nav, 'userAgentData')) def(nav, 'userAgentData', undefined)
  } else {
    const copy = (l: Brand[]) => l.map((b) => ({ brand: b.brand, version: b.version }))
    const high: Record<string, unknown> = {
      architecture: u.architecture,
      bitness: u.bitness,
      brands: copy(u.brands),
      fullVersionList: copy(u.fullVersionList),
      mobile: u.mobile,
      model: u.model,
      platform: u.platform,
      platformVersion: u.platformVersion,
      uaFullVersion: u.uaFullVersion,
      wow64: u.wow64,
    }
    const low = () => ({ brands: copy(u.brands), mobile: u.mobile, platform: u.platform })
    const ctor = (globalThis as unknown as { NavigatorUAData?: { prototype: object } }).NavigatorUAData
    const data = Object.create(ctor ? ctor.prototype : Object.prototype)
    Object.defineProperties(data, {
      brands: { value: Object.freeze(copy(u.brands)), enumerable: true },
      mobile: { value: u.mobile, enumerable: true },
      platform: { value: u.platform, enumerable: true },
      getHighEntropyValues: {
        value: (hints: string[]) => {
          const out: Record<string, unknown> = { ...low() }
          for (const h of Array.isArray(hints) ? hints : []) if (h in high) out[h] = high[h]
          return Promise.resolve(out)
        },
      },
      toJSON: { value: low },
    })
    def(nav, 'userAgentData', data)
  }

  if (p.hideChrome && !Reflect.deleteProperty(window, 'chrome')) def(window, 'chrome', undefined)
}
