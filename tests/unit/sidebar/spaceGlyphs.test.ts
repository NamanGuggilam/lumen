import { describe, expect, it } from 'vitest'
import { SPACE_ICON_NAMES } from '../../../src/shared/spaceIcons'
import { readFileSync } from 'node:fs'
import { buildSpaceView } from '../../../src/renderer/src/chrome/sidebar/model'
import { MOCK_SNAPSHOT } from '../../../src/renderer/src/chrome/sidebar/mock'

describe('space glyphs', () => {
  it('every picker name has a Lucide component', () => {
    const src = readFileSync('src/renderer/src/chrome/sidebar/spaceIcons.tsx', 'utf8')
    const map = src.slice(src.indexOf('SPACE_GLYPHS'), src.indexOf('/** One Space glyph'))
    for (const n of SPACE_ICON_NAMES) expect(map.includes(`'${n}':`) || map.includes(`  ${n}:`), n).toBe(true)
  })
  it('locked rows carry their unlocked subpages in the view', () => {
    const v = buildSpaceView(MOCK_SNAPSHOT, 'space-1')
    const kn = v.lockedNodes.find((n) => n.tab.id === 'tab-kn')!
    expect(kn.children.map((c) => c.title)).toEqual(['kn-isco: pull requests', 'kn-isco: issue #4'])
    expect(v.tree.some((n) => n.tab.parentId)).toBe(false)
    expect(v.items.some((it) => it.kind === 'tab' && it.node.tab.id === kn.children[0]!.id)).toBe(false)
  })
})
