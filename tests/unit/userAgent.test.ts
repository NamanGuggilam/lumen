import { describe, expect, it } from 'vitest'
import { cleanUserAgent, reduceChromeUA } from '../../src/main/compat/userAgent'

const ELECTRON_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Lumen/0.1.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36'
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.75 Safari/537.36'

describe('cleanUserAgent', () => {
  it('strips Electron and app tokens, leaving a normal Chrome UA', () => {
    expect(cleanUserAgent(ELECTRON_UA)).toBe(CHROME_UA)
    expect(cleanUserAgent(ELECTRON_UA)).not.toMatch(/electron|lumen/i)
  })
  it('is case-insensitive for the app name and idempotent', () => {
    expect(cleanUserAgent(CHROME_UA.replace('Chrome/', 'lumen/9 Chrome/'))).toBe(CHROME_UA)
    expect(cleanUserAgent(CHROME_UA)).toBe(CHROME_UA)
  })
})

describe('reduceChromeUA', () => {
  it('reduces to Chrome/N.0.0.0 and is idempotent', () => {
    expect(reduceChromeUA(CHROME_UA)).toContain('Chrome/156.0.0.0')
    expect(reduceChromeUA(reduceChromeUA(CHROME_UA))).toBe(reduceChromeUA(CHROME_UA))
  })
})
