import { describe, expect, it } from 'vitest'
import type { PaletteIndex } from '../../../src/shared/palette'
import { prepareIndex, rankPalette } from '../../../src/shared/paletteRank'

const WORDS = ['github', 'pull', 'requests', 'react', 'hooks', 'guide', 'rust', 'async', 'news', 'recipe', 'apple', 'silicon', 'black', 'hole', 'kerr', 'orbit', 'docs', 'api', 'reference', 'blog', 'video', 'music', 'mail', 'calendar', 'physics', 'paper', 'arxiv', 'notes']
let seed = 42
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const pick = () => WORDS[Math.floor(rnd() * WORDS.length)]!
const phrase = (n: number) => Array.from({ length: n }, pick).join(' ')

function generate(): PaletteIndex {
  const NOW = Date.now()
  return {
    version: 1,
    activeSpaceId: 's0',
    spaces: Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, name: `Space ${i}`, color: '#123456' })),
    tabs: Array.from({ length: 300 }, (_, i) => ({
      id: `t${i}`, spaceId: `s${i % 5}`, title: phrase(4), url: `https://${pick()}.com/${pick()}/${i}`, lastFocusedAt: NOW - i * 1000, locked: i % 20 === 0,
    })),
    history: Array.from({ length: 10_000 }, (_, i) => ({
      url: `https://www.${pick()}${pick()}.com/${pick()}/${pick()}?id=${i}`, title: `${phrase(5)} - ${pick()}`, frecency: 10 + (i % 500), lastVisitAt: NOW - i * 1000, visitCount: 1 + (i % 9),
    })),
    archived: Array.from({ length: 500 }, (_, i) => ({
      id: `a${i}`, spaceId: `s${i % 5}`, title: phrase(4), url: `https://${pick()}.org/${i}`, archivedAt: NOW - i * 5000,
    })),
    actions: Array.from({ length: 60 }, (_, i) => ({
      key: `act${i}`, title: `${pick()} ${pick()} action`, keywords: [pick(), pick()], shortcut: i % 3 ? 'CmdOrCtrl+Shift+X' : undefined, action: { kind: 'createSpace' as const },
    })),
    engineName: 'Google',
    searchTemplate: 'https://www.google.com/search?q=%s',
  }
}

describe('palette perf', () => {
  it('prepareIndex(10k) < 50ms; each keystroke 1..8 chars < 16ms', () => {
    const idx = generate()
    prepareIndex(idx) // warm JIT
    // Best of 3, like the keystrokes below: one run under the parallel suite's load could exceed the budget alone.
    let prep = prepareIndex(idx)
    let prepMs = Infinity
    for (let pass = 0; pass < 3; pass++) {
      const t0 = performance.now()
      prep = prepareIndex(idx)
      prepMs = Math.min(prepMs, performance.now() - t0)
    }

    const seqs = ['react ho', 'gthbprq', 'apple si']
    for (const w of seqs) for (let n = 1; n <= w.length; n++) rankPalette(prep, w.slice(0, n), {}) // warm-up
    // Each keystroke is timed in 3 passes and the fastest is kept, so a GC pause or a busy CI
    // neighbour (the suite runs files in parallel) can't fail the budget; real regressions still do.
    const times: number[] = []
    for (const w of seqs) {
      for (let n = 1; n <= w.length; n++) {
        let best = Infinity
        for (let pass = 0; pass < 3; pass++) {
          const s0 = performance.now()
          const r = rankPalette(prep, w.slice(0, n), {})
          best = Math.min(best, performance.now() - s0)
          expect(r.top).not.toBeNull()
        }
        times.push(best)
      }
    }
    const max = Math.max(...times)
    process.stderr.write("\n" + 
      `[perf] prepareIndex(10k history, 300 tabs, 500 archived, 60 actions) = ${prepMs.toFixed(1)}ms; ` +
        `per-keystroke ms: ${times.map((t) => t.toFixed(2)).join(', ')}; max = ${max.toFixed(2)}ms\n`,
    )
    expect(prepMs).toBeLessThan(50)
    expect(max).toBeLessThan(16)
  })
})
