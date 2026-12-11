/**
 * Themes (Phase 5): a theme is the visual subset of settings, shareable as JSON.
 * Pure module (zod only): validation, settings <-> theme, user colour CSS, contrast.
 */
import { z } from 'zod'
import { DEFAULT_SETTINGS, SettingsSchema, type DeepPartial, type Settings } from './settings'

export const THEME_FORMAT = 'lumen-theme'
export const THEME_VERSION = 1

const appearance = SettingsSchema.shape.appearance.unwrap()
const glass = appearance.shape.glass.unwrap()
const font = appearance.shape.font.unwrap()
const colors = appearance.shape.colors.unwrap()

/**
 * Theme file. Every visual field reuses the settings schema (same bounds, same defaults),
 * so a theme can never hold a value settings would reject.
 */
export const ThemeSchema = z.object({
  format: z.literal(THEME_FORMAT),
  version: z.literal(THEME_VERSION),
  name: z.string().trim().min(1).max(60).default('Untitled theme'),
  accent: appearance.shape.accent,
  radius: appearance.shape.radius,
  pageInset: appearance.shape.pageInset,
  density: appearance.shape.density,
  glass: z.object({ blur: glass.shape.blur, tintOpacity: glass.shape.tintOpacity }).prefault({}),
  font: z.object({ ui: font.shape.ui, serif: font.shape.serif, size: font.shape.size }).prefault({}),
  colors: colors.prefault({}),
})

export type Theme = z.infer<typeof ThemeSchema>
export type ThemeColors = Settings['appearance']['colors']
export type ThemeMode = keyof ThemeColors

export function themeFromSettings(s: Settings, name: string): Theme {
  const a = s.appearance
  return ThemeSchema.parse({
    format: THEME_FORMAT,
    version: THEME_VERSION,
    name: name.trim() || 'Untitled theme',
    accent: a.accent,
    radius: a.radius,
    pageInset: a.pageInset,
    density: a.density,
    glass: { blur: a.glass.blur, tintOpacity: a.glass.tintOpacity },
    font: { ui: a.font.ui, serif: a.font.serif, size: a.font.size },
    colors: a.colors,
  })
}

/** The settings patch that applies a theme. Fields a theme doesn't own are untouched. */
export function themeToPatch(t: Theme): DeepPartial<Settings> {
  return {
    appearance: {
      accent: t.accent,
      radius: t.radius,
      pageInset: t.pageInset,
      density: t.density,
      glass: { blur: t.glass.blur, tintOpacity: t.glass.tintOpacity },
      font: { ui: t.font.ui, serif: t.font.serif, size: t.font.size },
      colors: t.colors,
    },
  }
}

/** Patch that puts every theme-owned value back to its default. */
export function defaultThemePatch(): DeepPartial<Settings> {
  return themeToPatch(themeFromSettings(DEFAULT_SETTINGS, 'Default'))
}

export type ThemeParse = { ok: true; theme: Theme } | { ok: false; error: string }

export function parseTheme(json: string): ThemeParse {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw as { format?: unknown }).format !== THEME_FORMAT)
    return { ok: false, error: 'That file is not a Lumen theme.' }
  if ((raw as { version?: unknown }).version !== THEME_VERSION) return { ok: false, error: 'That theme is from a different version of Lumen.' }
  const r = ThemeSchema.safeParse(raw)
  if (!r.success) {
    const where = r.error.issues[0]?.path.join('.') || 'theme'
    return { ok: false, error: `That theme has an invalid value (${where}).` }
  }
  return { ok: true, theme: r.data }
}

// ── colour ──────────────────────────────────────────────────────────────────

const HEX = /^#([0-9a-f]{6})$/i

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = HEX.exec(hex)
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** WCAG 2.x contrast ratio between two #rrggbb colours (1–21), or null if either is invalid. */
export function contrastRatio(a: string, b: string): number | null {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return null
  const lum = (rgb: [number, number, number]) => {
    const [r, g, bl] = rgb.map((c) => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(ra), lum(rb)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Declarations overriding the base tokens for one mode ('' fields keep the built-in values). */
function modeDecls(c: ThemeColors[ThemeMode], mode: ThemeMode, accent: string): string[] {
  const out: string[] = []
  if (hexToRgb(accent)) out.push(`--accent: ${accent.toLowerCase()};`)
  const bg = hexToRgb(c.background)
  if (bg) {
    out.push(`--bg: ${c.background.toLowerCase()};`, `--bg-rgb: ${bg.join(' ')};`)
  }
  if (hexToRgb(c.surface)) {
    const s = c.surface.toLowerCase()
    out.push(`--surface: ${s};`)
    // Raised sits between surface and the window in light, a touch lighter than surface in dark
    // (matches how the built-in tokens relate).
    out.push(mode === 'light' ? `--surface-raised: color-mix(in srgb, ${s} 60%, var(--bg));` : `--surface-raised: color-mix(in srgb, ${s} 94%, var(--text));`)
  }
  return out
}

/**
 * CSS that layers the user's accent and surface colours over tokens.css. It mirrors the token
 * selectors (light, explicit dark, system dark, and the .theme-light/.theme-dark preview
 * classes) so specificity matches and the override wins by source order. '' when unused.
 */
export function themeColorCss(c: ThemeColors, accent = ''): string {
  const light = modeDecls(c.light, 'light', accent)
  const dark = modeDecls(c.dark, 'dark', accent)
  const block = (sel: string, decls: string[]) => `${sel} {\n  ${decls.join('\n  ')}\n}`
  const parts: string[] = []
  // `.tokens-base` opts an element out, so the editor can read the built-in tokens (see contrastIssues).
  if (light.length) parts.push(block(":root,\n.theme-light:not(.tokens-base)", light))
  if (dark.length) {
    parts.push(block(":root[data-theme='dark'],\n.theme-dark:not(.tokens-base)", dark))
    parts.push(`@media (prefers-color-scheme: dark) {\n${block(":root:not([data-theme='light'])", dark)}\n}`)
  }
  return parts.join('\n')
}

/** Built-in token values for one mode (read from a `.theme-<mode>.tokens-base` element). */
export interface BaseTokens {
  bg: string
  surface: string
  text: string
  textSecondary: string
}

/** WCAG AA for body text. */
export const AA_RATIO = 4.5

/**
 * Which text/background pairs fall below AA if these colours were applied. Text tokens are
 * never themed, so only the user's window/card colours (or the built-ins) vary. Same pairs
 * as the preview readout.
 */
export function contrastIssues(c: ThemeColors, base: Record<ThemeMode, BaseTokens>): string[] {
  const out: string[] = []
  for (const mode of ['light', 'dark'] as const) {
    const b = base[mode]
    const bg = c[mode].background || b.bg
    const surface = c[mode].surface || b.surface
    const name = mode === 'light' ? 'Light' : 'Dark'
    const pairs: [string, string, string][] = [
      ['text on window', b.text, bg],
      ['text on card', b.text, surface],
      ['secondary text on card', b.textSecondary, surface],
    ]
    for (const [label, fg, back] of pairs) {
      const r = contrastRatio(fg, back)
      if (r !== null && r < AA_RATIO) out.push(`${name}: ${label} (${r.toFixed(1)}:1)`)
    }
  }
  return out
}

/** The window styles in the order the "Window Style" command steps through them. */
export const WINDOW_STYLES = ['classic', 'nebula', 'glass'] as const
export type WindowStyle = (typeof WINDOW_STYLES)[number]
export function nextWindowStyle(cur: WindowStyle): WindowStyle {
  return WINDOW_STYLES[(WINDOW_STYLES.indexOf(cur) + 1) % WINDOW_STYLES.length]!
}
