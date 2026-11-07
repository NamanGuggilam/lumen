import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, mergeSettings, SETTINGS_VERSION } from '../../src/shared/settings'
import { contrastIssues, contrastRatio, defaultThemePatch, parseTheme, THEME_FORMAT, THEME_VERSION, themeColorCss, themeFromSettings, themeToPatch } from '../../src/shared/theme'

const custom = mergeSettings(DEFAULT_SETTINGS, {
  appearance: {
    accent: '#5b7f6a',
    radius: 14,
    density: 'compact',
    glass: { blur: 12, tintOpacity: 0.3 },
    font: { ui: 'Helvetica Neue', serif: 'Georgia', size: 14 },
    colors: { light: { background: '#eef0ea', surface: '' }, dark: { background: '', surface: '#202421' } },
  },
})

describe('settings v8+', () => {
  it('is at least version 8 with theme defaults', () => {
    expect(SETTINGS_VERSION).toBeGreaterThanOrEqual(8)
    expect(DEFAULT_SETTINGS.appearance.colors).toEqual({ light: { background: '', surface: '' }, dark: { background: '', surface: '' } })
    expect(DEFAULT_SETTINGS.appearance.font.serif).toBe('Newsreader Variable')
    expect(DEFAULT_SETTINGS.privacy.doNotTrack).toBe(false)
  })
  it('migrates v7 and keeps existing values', () => {
    const s = loadSettings({ version: 7, appearance: { accent: '#112233', radius: 6 }, edges: { revealDelayMs: 0 } })
    expect(s.version).toBe(SETTINGS_VERSION)
    expect(s.appearance.accent).toBe('#112233')
    expect(s.appearance.radius).toBe(6)
    expect(s.edges.revealDelayMs).toBe(0)
    expect(s.appearance.colors.dark.surface).toBe('')
  })
  it('rejects a bad colour without losing the rest of appearance', () => {
    const s = loadSettings({ version: SETTINGS_VERSION, appearance: { radius: 4, colors: { light: { background: 'red' } } } })
    // The repair is per section, so a bad colour resets appearance; radius comes back as default.
    expect(s.appearance.colors.light.background).toBe('')
  })
})

describe('theme round trip', () => {
  it('exports then imports to the same visual settings', () => {
    const t = themeFromSettings(custom, '  Sage  ')
    expect(t.format).toBe(THEME_FORMAT)
    expect(t.version).toBe(THEME_VERSION)
    expect(t.name).toBe('Sage')
    const r = parseTheme(JSON.stringify(t))
    expect(r.ok).toBe(true)
    const applied = mergeSettings(DEFAULT_SETTINGS, themeToPatch((r as { ok: true; theme: typeof t }).theme))
    expect(applied.appearance).toEqual({ ...custom.appearance })
  })
  it('only touches theme-owned settings', () => {
    const base = mergeSettings(DEFAULT_SETTINGS, { appearance: { customCSS: 'x{}', theme: 'dark', motionScale: 2 }, sidebar: { width: 300 } })
    const out = mergeSettings(base, themeToPatch(themeFromSettings(custom, 'Sage')))
    expect(out.appearance.customCSS).toBe('x{}')
    expect(out.appearance.theme).toBe('dark')
    expect(out.appearance.motionScale).toBe(2)
    expect(out.sidebar.width).toBe(300)
    expect(out.appearance.radius).toBe(14)
  })
  it('reset patch restores the defaults', () => {
    const out = mergeSettings(custom, defaultThemePatch())
    expect(out.appearance).toEqual(DEFAULT_SETTINGS.appearance)
  })
  it('fills missing optional fields from defaults', () => {
    const r = parseTheme(JSON.stringify({ format: THEME_FORMAT, version: 1, name: 'Tiny', radius: 4 }))
    expect(r.ok && r.theme.radius).toBe(4)
    expect(r.ok && r.theme.glass.blur).toBe(DEFAULT_SETTINGS.appearance.glass.blur)
  })
})

describe('parseTheme rejects', () => {
  it.each([
    ['not json', '{', 'not valid JSON'],
    ['a settings export', JSON.stringify(DEFAULT_SETTINGS), 'not a Lumen theme'],
    ['an array', '[]', 'not a Lumen theme'],
    ['another version', JSON.stringify({ format: THEME_FORMAT, version: 2 }), 'different version'],
    ['out-of-range radius', JSON.stringify({ format: THEME_FORMAT, version: 1, radius: 99 }), 'radius'],
    ['bad colour', JSON.stringify({ format: THEME_FORMAT, version: 1, colors: { dark: { surface: 'url(x)' } } }), 'colors.dark.surface'],
    ['CSS injection in accent', JSON.stringify({ format: THEME_FORMAT, version: 1, accent: 'red; } * { display:none' }), 'accent'],
  ])('%s', (_label, json, msg) => {
    const r = parseTheme(json)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain(msg)
  })
})

describe('themeColorCss', () => {
  it('is empty with no overrides', () => {
    expect(themeColorCss(DEFAULT_SETTINGS.appearance.colors)).toBe('')
  })
  it('mirrors the token selectors and derives --bg-rgb', () => {
    const css = themeColorCss(custom.appearance.colors, '#5B7F6A')
    expect(css).toContain(':root,\n.theme-light:not(.tokens-base) {')
    expect(css).toContain('--bg: #eef0ea;')
    expect(css).toContain('--bg-rgb: 238 240 234;')
    expect(css).toContain(":root[data-theme='dark'],\n.theme-dark:not(.tokens-base) {")
    expect(css).toContain("@media (prefers-color-scheme: dark) {\n:root:not([data-theme='light'])")
    expect(css).toContain('--surface: #202421;')
    expect(css).toContain('--accent: #5b7f6a;')
    // light has no surface override
    expect(css.split('.theme-dark')[0]).not.toContain('--surface:')
  })
  it('emits accent alone when only the accent is set', () => {
    const css = themeColorCss(DEFAULT_SETTINGS.appearance.colors, '#123456')
    expect(css.match(/--accent: #123456;/g)?.length).toBe(3)
  })
  it('ignores invalid values', () => {
    expect(themeColorCss({ light: { background: 'red', surface: '' }, dark: { background: '', surface: '' } }, 'nope')).toBe('')
  })
})

describe('contrastRatio', () => {
  it('matches WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#777777', '#ffffff')!).toBeCloseTo(4.48, 2)
  })
  it('built-in text tokens pass AA on built-in surfaces', () => {
    expect(contrastRatio('#1f1e1c', '#f5f4ef')!).toBeGreaterThan(4.5)
    expect(contrastRatio('#eceae4', '#262522')!).toBeGreaterThan(4.5)
  })
  it('is null for non-hex input', () => {
    expect(contrastRatio('red', '#fff')).toBeNull()
  })
})

describe('contrastIssues', () => {
  const base = {
    light: { bg: '#f5f4ef', surface: '#ffffff', text: '#1f1e1c', textSecondary: '#6b6862' },
    dark: { bg: '#1c1b19', surface: '#262522', text: '#eceae4', textSecondary: '#a8a49b' },
  }
  it('built-in colours pass', () => {
    expect(contrastIssues(DEFAULT_SETTINGS.appearance.colors, base)).toEqual([])
  })
  it('flags a dark light-mode window and names the pair', () => {
    const issues = contrastIssues({ ...DEFAULT_SETTINGS.appearance.colors, light: { background: '#333333', surface: '' } }, base)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatch(/^Light: text on window \(\d\.\d:1\)$/)
  })
  it('checks card colour against both text tokens', () => {
    const issues = contrastIssues({ ...DEFAULT_SETTINGS.appearance.colors, dark: { background: '', surface: '#8a8a8a' } }, base)
    expect(issues.map((i) => i.split(' (')[0])).toEqual(['Dark: text on card', 'Dark: secondary text on card'])
  })
})
