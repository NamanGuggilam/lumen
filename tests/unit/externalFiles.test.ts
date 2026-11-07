import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { urlForOpenedFile, urlFromWeblocXml } from '../../src/main/externalFiles'

const xml = (url: string) => `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>URL</key><string>${url}</string></dict></plist>`

describe('opened files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lumen-files-'))
  it('reads the URL from an XML .webloc (http(s) only, entities decoded)', () => {
    expect(urlFromWeblocXml(xml('https://example.com/a?b=1&amp;c=2'))).toBe('https://example.com/a?b=1&c=2')
    expect(urlFromWeblocXml(xml('javascript:alert(1)'))).toBeNull()
    expect(urlFromWeblocXml('<plist/>')).toBeNull()
  })
  it('opens .html as a file:// URL and .webloc as its link', () => {
    const html = join(dir, 'page one.html')
    writeFileSync(html, '<p>x')
    expect(urlForOpenedFile(html)).toBe(`file://${html.replace(/ /g, '%20')}`)
    const wl = join(dir, 'link.webloc')
    writeFileSync(wl, xml('https://lumen.example/'))
    expect(urlForOpenedFile(wl)).toBe('https://lumen.example/')
  })
  it('binary .webloc goes through plutil; anything else opens nothing', () => {
    const bin = join(dir, 'bin.webloc')
    writeFileSync(bin, Buffer.from([0x62, 0x70, 0x6c, 0x69, 0x73, 0x74])) // "bplist"
    expect(urlForOpenedFile(bin, () => 'https://from-plutil.example/\n')).toBe('https://from-plutil.example/')
    expect(urlForOpenedFile(bin, () => 'file:///etc/passwd')).toBeNull()
    expect(urlForOpenedFile(join(dir, 'x.pdf'))).toBeNull()
  })
})
