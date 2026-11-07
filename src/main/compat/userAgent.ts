/**
 * User-agent policy (pure, unit-tested): present as plain Chrome for our Chromium version.
 * Strip the "Electron/x.y" and "<AppName>/x.y" tokens Electron adds; use Chrome's reduced UA form.
 * There are no per-site identity changes: Lumen reports one consistent Chrome identity everywhere.
 */

/** Remove Electron/app tokens: "... Chrome/156.0 Electron/45.2.1 Safari/537.36" -> "... Chrome/156.0 Safari/537.36". */
export function cleanUserAgent(ua: string, appNames: string[] = ['Lumen']): string {
  let out = ua.replace(/\s+Electron\/\S+/gi, '')
  for (const name of appNames) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\s+${esc}\\/\\S+`, 'gi'), '')
  }
  return out.replace(/\s{2,}/g, ' ').trim()
}

/** Chrome's reduced UA form ("Chrome/156.0.0.0"): what real Chrome sends. Idempotent. */
export function reduceChromeUA(ua: string): string {
  return ua.replace(/Chrome\/(\d+)\.\d+\.\d+\.\d+/, 'Chrome/$1.0.0.0')
}
