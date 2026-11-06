import type { BrowserAPI } from '../../shared/ipc'

declare global {
  interface Window {
    browserAPI: BrowserAPI
  }
}
export {}
