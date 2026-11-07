/**
 * "Don't track me" request signals (settings.privacy.doNotTrack). Pure, so it is unit-tested.
 * DNT is the legacy header; Sec-GPC is Global Privacy Control, which some laws (e.g. CCPA) give weight to.
 */
export function withPrivacySignals(headers: Record<string, string>, on: boolean): Record<string, string> {
  if (!on) return headers
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    const key = k.toLowerCase()
    if (key !== 'dnt' && key !== 'sec-gpc') out[k] = v
  }
  out['DNT'] = '1'
  out['Sec-GPC'] = '1'
  return out
}
