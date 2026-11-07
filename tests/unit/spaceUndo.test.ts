import { describe, expect, it } from 'vitest'
import type { Toast } from '../../src/shared/model'
import { buildSpaceDeletedToast, LOCKED_CLOSE_TOAST_TEXT, SPACE_UNDO_MAX_MS, spaceDeletedToastId, undoableSpaceId, UndoWindow } from '../../src/shared/spaceUndo'

describe('space delete toast', () => {
  it('has a stable id and the Undo kind', () => {
    const t = buildSpaceDeletedToast('s1')
    expect(t).toMatchObject({ id: spaceDeletedToastId('s1'), kind: 'spaceDeleted', text: 'Space deleted', spaceId: 's1' })
  })
  it('⌘Z targets the newest delete whose toast is still showing', () => {
    const info: Toast = { id: 'x', kind: 'info', text: 'hi', archivedIds: [] }
    expect(undoableSpaceId([])).toBeNull()
    expect(undoableSpaceId([info])).toBeNull()
    expect(undoableSpaceId([buildSpaceDeletedToast('a'), info, buildSpaceDeletedToast('b'), info])).toBe('b')
  })
  it('the locked refusal text is exact', () => {
    expect(LOCKED_CLOSE_TOAST_TEXT).toBe('Locked: unlock to close')
  })
})

describe('UndoWindow', () => {
  it('takes inside the window, purges once, and refuses afterwards', () => {
    let now = 1000
    const w = new UndoWindow<string>(() => now)
    w.add('a', 'A')
    w.add('b', 'B')
    now += 5000
    expect(w.has('a')).toBe(true)
    expect(w.take('a')).toBe('A')
    expect(w.take('a')).toBeNull() // restored already
    expect(w.purge('b')).toBe('B') // toast dismissed
    expect(w.take('b')).toBeNull() // purged: cannot be restored
    expect(w.size).toBe(0)
  })
  it('lists expired entries for the backstop and refuses to restore them', () => {
    let now = 0
    const w = new UndoWindow<number>(() => now, 100)
    w.add('old', 1)
    now = 60
    w.add('new', 2)
    now = 120
    expect(w.expired()).toEqual(['old'])
    expect(w.take('old')).toBeNull()
    expect(w.take('new')).toBe(2)
  })
  it('the default backstop is longer than a toast', () => {
    expect(SPACE_UNDO_MAX_MS).toBeGreaterThan(8000)
  })
})
