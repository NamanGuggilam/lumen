import { describe, expect, it } from 'vitest'
import { outlineJumpScript, outlineScript, recentPages, sanitizeOutline } from '../../src/shared/sidebarExtras'

describe('page outline', () => {
  const heading = (tag: string, text: string, visible = true) => ({ tagName: tag, innerText: text, getClientRects: () => (visible ? [1] : []) })
  const run = (hs: unknown[]) => new Function('document', `return ${outlineScript()}`)({ querySelectorAll: () => hs })
  it('lists visible h1–h3 with their level and position; hidden and empty ones are skipped', () => {
    expect(run([heading('H1', '  Kerr\n metric '), heading('H2', 'Orbits', false), heading('H3', ''), heading('H2', 'ISCO')])).toEqual([
      { level: 1, text: 'Kerr metric', index: 0 },
      { level: 2, text: 'ISCO', index: 3 },
    ])
  })
  it('the jump script scrolls the heading at that position', () => {
    let scrolled = -1
    const hs = [0, 1, 2].map((i) => ({ scrollIntoView: () => (scrolled = i) }))
    expect(new Function('document', `return ${outlineJumpScript(2)}`)({ querySelectorAll: () => hs })).toBe(true)
    expect(scrolled).toBe(2)
    expect(new Function('document', `return ${outlineJumpScript(9)}`)({ querySelectorAll: () => hs })).toBe(false)
  })
  it('what a page returns is cleaned', () => {
    expect(sanitizeOutline([{ level: 9, text: ' a  b ', index: 2 }, { level: 1, text: '', index: 0 }, { level: 1, text: 'x', index: -1 }, 'junk', null])).toEqual([{ level: 3, text: 'a b', index: 2 }])
    expect(sanitizeOutline('nope')).toEqual([])
  })
})

describe('recent pages', () => {
  it('newest first, skipping pages that are open, repeats, and non-web addresses', () => {
    const hist = [
      { url: 'https://a.test/x/', title: 'A' },
      { url: 'https://a.test/x', title: 'A again' },
      { url: 'https://open.test/p?q=1', title: 'Open' },
      { url: 'lumen://settings', title: 'Settings' },
      { url: 'https://b.test/', title: '' },
      { url: 'https://c.test/', title: 'C' },
      { url: 'https://d.test/', title: 'D' },
    ]
    expect(recentPages(hist, ['https://open.test/p'])).toEqual([
      { url: 'https://a.test/x/', title: 'A' },
      { url: 'https://b.test/', title: 'https://b.test/' },
      { url: 'https://c.test/', title: 'C' },
    ])
  })
})
