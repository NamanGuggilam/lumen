import { describe, expect, it } from 'vitest'
import { favoriteSlot, finalIndex } from '../../../src/renderer/src/chrome/sidebar/favoritesDnd'
import { COMMANDS } from '../../../src/shared/commands'

// Two rows of three tiles, 70 wide, 40 tall, 8 gap.
const tile = (col: number, row: number) => ({ left: col * 78, top: row * 48, right: col * 78 + 70, bottom: row * 48 + 40 })
const grid = [0, 1, 2].flatMap((c) => [tile(c, 0)]).concat([0, 1, 2].map((c) => tile(c, 1)))

describe('favorites drop slots', () => {
  it('left half of a tile is before it, right half after', () => {
    expect(favoriteSlot({ x: 10, y: 20 }, grid)).toBe(0)
    expect(favoriteSlot({ x: 60, y: 20 }, grid)).toBe(1)
    expect(favoriteSlot({ x: 90, y: 20 }, grid)).toBe(1)
    expect(favoriteSlot({ x: 150, y: 20 }, grid)).toBe(2)
  })
  it('second row picks the second row even when x is outside', () => {
    expect(favoriteSlot({ x: 5, y: 70 }, grid)).toBe(3)
    expect(favoriteSlot({ x: 500, y: 70 }, grid)).toBe(6)
  })
  it('empty grid is slot 0', () => {
    expect(favoriteSlot({ x: 1, y: 1 }, [])).toBe(0)
  })
  it('final index accounts for removing the dragged tile', () => {
    expect(finalIndex(1, 0)).toBe(0)
    expect(finalIndex(1, 1)).toBe(1) // dropped in place
    expect(finalIndex(1, 2)).toBe(1) // just after itself: in place
    expect(finalIndex(1, 4)).toBe(3)
    expect(finalIndex(4, 1)).toBe(1)
  })
})

describe('tab.favorite command', () => {
  it('has a safe ⌘ default', () => {
    expect(COMMANDS['tab.favorite'].accelerator).toBe('CmdOrCtrl+D') // Arc-style ⌘D pin
  })
})
