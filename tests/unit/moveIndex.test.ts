import { describe, expect, it } from 'vitest'
import { looseTabIndexToModelIndex } from '../../src/main/ipc'

// Model's combined loose list for a Space: folders and loose tabs share one ordering.
const list = [
  { type: 'tab' as const, id: 'a' },
  { type: 'folder' as const, id: 'F' },
  { type: 'tab' as const, id: 'b' },
  { type: 'tab' as const, id: 'c' },
]
const model = { looseList: () => list }

describe('looseTabIndexToModelIndex (sidebar loose-tab index → model combined index)', () => {
  it('lands right before the k-th loose tab', () => {
    expect(looseTabIndexToModelIndex(model, 's', 'x', 0)).toBe(0) // before a
    expect(looseTabIndexToModelIndex(model, 's', 'x', 1)).toBe(2) // before b (after folder F)
    expect(looseTabIndexToModelIndex(model, 's', 'x', 2)).toBe(3) // before c
  })
  it('k past the end appends', () => {
    expect(looseTabIndexToModelIndex(model, 's', 'x', 3)).toBe(4)
    expect(looseTabIndexToModelIndex(model, 's', 'x', 99)).toBe(4)
  })
  it('excludes the moved tab itself (index is post-removal)', () => {
    // moving "a" to sidebar index 1 = after b → before c, combined [F, b, c] → index 2
    expect(looseTabIndexToModelIndex(model, 's', 'a', 1)).toBe(2)
    // moving "c" to sidebar index 0 → before a
    expect(looseTabIndexToModelIndex(model, 's', 'c', 0)).toBe(0)
  })
})
