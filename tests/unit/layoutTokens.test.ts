import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SPACE_RAIL_PX } from '../../src/shared/layout'

describe('Space rail width', () => {
  it('the CSS token --rail-width matches SPACE_RAIL_PX', () => {
    const css = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')
    const m = /--rail-width:\s*(\d+)px/.exec(css)
    expect(m, '--rail-width missing from tokens.css').not.toBeNull()
    expect(Number(m![1])).toBe(SPACE_RAIL_PX)
  })
})

describe('Right panel grip', () => {
  it('the CSS token --panel-grip matches PANEL_GRIP_PX', async () => {
    const { PANEL_GRIP_PX } = await import('../../src/shared/panels')
    const css = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')
    const m = /--panel-grip:\s*(\d+)px/.exec(css)
    expect(m, '--panel-grip missing from tokens.css').not.toBeNull()
    expect(Number(m![1])).toBe(PANEL_GRIP_PX)
  })
})
