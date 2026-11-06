/**
 * Real Google Chrome client hints (pure, unit-tested). One source of truth for BOTH the
 * Sec-CH-UA* request headers and the JS-side navigator.userAgentData, so they cannot disagree.
 */
import type { Brand, UaDataPayload } from '../../shared/googleIdentity'

export interface ChromeHintsInput {
  /** process.versions.chrome, e.g. "156.0.8078.75" */
  chromeVersion: string
  /** process.platform */
  platform: string
  /** process.arch */
  arch: string
  /** process.getSystemVersion(), e.g. "27.0.1" */
  platformVersion: string
}

/**
 * Chromium's GREASE brand list (components/embedder_support/user_agent_utils.cc): a "Not?A_Brand"
 * entry whose punctuation, version and position all derive from the major version.
 */
export function greaseBrand(major: number): Brand & { order: number[] } {
  const chars = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_']
  const versions = ['8', '99', '24']
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  return {
    brand: `Not${chars[major % 11]!}A${chars[(major + 1) % 11]!}Brand`,
    version: versions[major % 3]!,
    order: orders[major % 6]!,
  }
}

function brandList(major: number, chromiumVersion: string, greaseVersion: string): Brand[] {
  const g = greaseBrand(major)
  const out: Brand[] = new Array(3)
  out[g.order[0]!] = { brand: g.brand, version: greaseVersion }
  out[g.order[1]!] = { brand: 'Chromium', version: chromiumVersion }
  out[g.order[2]!] = { brand: 'Google Chrome', version: chromiumVersion }
  return out
}

const PLATFORM_NAMES: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

export function chromeHints(i: ChromeHintsInput): UaDataPayload {
  const major = parseInt(i.chromeVersion.split('.')[0]!, 10)
  const g = greaseBrand(major)
  return {
    brands: brandList(major, String(major), g.version),
    fullVersionList: brandList(major, i.chromeVersion, `${g.version}.0.0.0`),
    mobile: false,
    platform: PLATFORM_NAMES[i.platform] ?? 'Unknown',
    platformVersion: i.platformVersion,
    architecture: i.arch === 'arm64' || i.arch === 'arm' ? 'arm' : 'x86',
    bitness: i.arch === 'ia32' || i.arch === 'arm' ? '32' : '64',
    model: '',
    uaFullVersion: i.chromeVersion,
    wow64: false,
  }
}

const list = (l: Brand[]) => l.map((b) => `"${b.brand}";v="${b.version}"`).join(', ')
const q = (s: string) => `"${s}"`

/** Header name (lower case) -> value, for every Sec-CH-UA* hint Chrome knows. */
export function chromeHintHeaders(h: UaDataPayload): Record<string, string> {
  return {
    'sec-ch-ua': list(h.brands),
    'sec-ch-ua-mobile': h.mobile ? '?1' : '?0',
    'sec-ch-ua-platform': q(h.platform),
    'sec-ch-ua-full-version-list': list(h.fullVersionList),
    'sec-ch-ua-full-version': q(h.uaFullVersion),
    'sec-ch-ua-platform-version': q(h.platformVersion),
    'sec-ch-ua-arch': q(h.architecture),
    'sec-ch-ua-bitness': q(h.bitness),
    'sec-ch-ua-model': q(h.model),
    'sec-ch-ua-wow64': h.wow64 ? '?1' : '?0',
  }
}

/** Always sent by Chrome, whether or not the server asked (the low-entropy hints). */
export const LOW_ENTROPY_HINTS = ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform'] as const
