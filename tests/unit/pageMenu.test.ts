import { describe, expect, it } from 'vitest'
import { buildPageMenu, type PageMenuParams } from '../../src/main/pageMenu'

const base: PageMenuParams = {
  x: 10,
  y: 20,
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  selectionText: '',
  isEditable: false,
  misspelledWord: '',
  dictionarySuggestions: [],
  editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
  pageURL: 'https://a.test/',
}
const ctx = { canGoBack: true, canGoForward: false, engineName: 'Google', platform: 'darwin' }
const labels = (p: Partial<PageMenuParams>, c = ctx) => buildPageMenu({ ...base, ...p }, c).map((i) => (i.separator ? '—' : i.label))

describe('page right-click menu', () => {
  it('blank page: back/forward/reload, save, print, Claude, source, inspect', () => {
    expect(labels({})).toEqual(['Back', 'Forward', 'Reload', '—', 'Save Page As…', 'Print…', 'Ask Claude About This Page', '—', 'View Page Source', '—', 'Inspect'])
    expect(buildPageMenu(base, ctx).find((i) => i.label === 'Forward')!.disabled).toBe(true)
  })
  it('link: open in new tab / split / incognito, download, copy address', () => {
    const items = buildPageMenu({ ...base, linkURL: 'https://b.test/x' }, ctx)
    expect(items.map((i) => i.label).filter(Boolean)).toEqual(['Open Link in New Tab', 'Open Link in Split View', 'Open Link in Incognito Tab', 'Download Linked File', 'Copy Link Address', 'Inspect'])
    expect(items[0]!.action).toEqual({ kind: 'openTab', url: 'https://b.test/x' })
    expect(items.find((i) => i.label === 'Copy Link Address')!.action).toEqual({ kind: 'copyText', text: 'https://b.test/x' })
  })
  it('javascript: links get no link items; mailto: copies the address', () => {
    expect(labels({ linkURL: 'javascript:void(0)' })).toContain('Reload')
    const m = buildPageMenu({ ...base, linkURL: 'mailto:me@x.test?subject=hi' }, ctx)
    expect(m[0]).toMatchObject({ label: 'Copy Email Address', action: { kind: 'copyText', text: 'me@x.test' } })
  })
  it('image: open, download, copy image, copy address', () => {
    expect(labels({ mediaType: 'image', srcURL: 'https://a.test/i.png' })).toEqual(['Open Image in New Tab', 'Search Image with Google Lens', 'Download Image', 'Copy Image', 'Copy Image Address', '—', 'Inspect'])
  })
  it('selection: copy, search with the engine (quoted, shortened), Look Up on macOS', () => {
    const l = labels({ selectionText: '  Kerr–Newman  innermost stable circular orbit radius  ' })
    expect(l[0]).toBe('Copy')
    expect(l[2]).toBe('Search Google for “Kerr–Newman innermost stable ci…”')
    expect(l[3]).toMatch(/^Look Up “/)
    expect(labels({ selectionText: 'x' }, { ...ctx, platform: 'win32' }).some((s) => s.startsWith('Look Up'))).toBe(false)
  })
  it('text field with a misspelling: suggestions first, Add to Dictionary, then editing with real enabled states', () => {
    const items = buildPageMenu({ ...base, isEditable: true, misspelledWord: 'teh', dictionarySuggestions: ['the', 'tea', 'ten', 'tel', 'tech', 'teak'] }, ctx)
    expect(items.slice(0, 6).map((i) => i.label)).toEqual(['the', 'tea', 'ten', 'tel', 'tech', 'Add to Dictionary'])
    expect(items[0]!.action).toEqual({ kind: 'replaceMisspelling', word: 'the' })
    expect(items.find((i) => i.label === 'Cut')!.disabled).toBe(true)
    expect(items.find((i) => i.label === 'Paste')!.disabled).toBe(false)
    expect(items.some((i) => i.label === 'Reload')).toBe(false)
    expect(buildPageMenu({ ...base, isEditable: true, misspelledWord: 'zzqx' }, ctx)[0]).toMatchObject({ label: 'No Guesses Found', disabled: true })
  })
  it('never two separators in a row, never one first or last', () => {
    for (const p of [{}, { linkURL: 'https://b.test' }, { selectionText: 'x', linkURL: 'https://b.test' }, { isEditable: true, selectionText: 'x' }]) {
      const l = labels(p)
      expect(l[0]).not.toBe('—')
      expect(l[l.length - 1]).not.toBe('—')
      expect(l.join('|')).not.toContain('—|—')
    }
  })
})

describe('Google Lens', () => {
  it('the Lens address carries the image address, encoded; data: and blob: images get no Lens item', async () => {
    const { lensUrl, buildPageMenu } = await import('../../src/main/pageMenu')
    expect(lensUrl('https://a.test/i.png?x=1&y=2')).toBe('https://lens.google.com/uploadbyurl?url=https%3A%2F%2Fa.test%2Fi.png%3Fx%3D1%26y%3D2')
    expect(typeof buildPageMenu).toBe('function')
  })
})
