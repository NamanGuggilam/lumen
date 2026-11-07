import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Lumen uses monochrome Lucide icons only: no emoji in the UI (owner's rule). This scans the renderer and shared
 * sources for Unicode Extended_Pictographic characters.
 *
 * ALLOWED are typographic / keyboard symbols that Unicode classifies as pictographic but that render as plain
 * text glyphs, never as colour emoji (we never append U+FE0F to them). Add to this list only for such symbols;
 * never for a real emoji.
 */
const ALLOWED = new Set<string>([
  '⌘', // ⌘ Command key
  '⌥', // ⌥ Option key
  '⇧', // ⇧ Shift key
  '↩', // ↩ Return key
  '→', // → arrow
  '←', // ← arrow
  '↑', // ↑ arrow
  '↓', // ↓ arrow
  '↔', // ↔ arrow
  '✓', // ✓ check mark (text)
  '✕', // ✕ multiplication x (text)
  '…', // … ellipsis
  '·', // · middle dot
  '©', // © copyright
  '®', // ® registered
  '™', // ™ trade mark
  '•', // • bullet
  '▸', // ▸ small triangle (disclosure)
  '▾', // ▾ small triangle (disclosure)
  '●', // ● black circle (text bullet)
  '★', // ★ star (text)
  '☆', // ☆ star (text)
])

const ROOTS = ['src/renderer/src', 'src/shared']
const EXT = /\.(ts|tsx|css|html)$/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (EXT.test(name)) out.push(p)
  }
  return out
}

describe('no emoji in UI sources', () => {
  it('finds no emoji or emoji-presentation characters (U+FE0F) in renderer and shared sources', () => {
    const bad: string[] = []
    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const lines = readFileSync(file, 'utf8').split('\n')
        lines.forEach((line, i) => {
          for (const ch of line.match(/\p{Extended_Pictographic}|️|\p{Emoji_Presentation}/gu) ?? []) {
            if (!ALLOWED.has(ch)) bad.push(`${relative('.', file)}:${i + 1} U+${ch.codePointAt(0)!.toString(16).toUpperCase()} ${ch}`)
          }
        })
      }
    }
    expect(bad, 'replace emoji with a Lucide icon from src/renderer/src/icons.tsx').toEqual([])
  })

  it('the scan really catches emoji (self-check)', () => {
    expect(/\p{Extended_Pictographic}/u.test('\u{1F9E9}')).toBe(true)
    expect(/\p{Extended_Pictographic}/u.test('⚛')).toBe(true)
    expect(ALLOWED.has('\u{1F9E9}')).toBe(false)
  })
})
