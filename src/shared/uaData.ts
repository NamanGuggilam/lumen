/** Chrome client-hint data shared by request headers (hintsPolicy) and the native CDP override (uaOverride). */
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
