import { describe, expect, it } from 'vitest'
import { DEFAULT_SHORTCUTS } from '../../../src/shared/commands'
import {
  assignShortcutPatch,
  canonicalAccelerator,
  eventToAccelerator,
  findConflict,
  formatAccelerator,
  formatAcceleratorText,
} from '../../../src/renderer/src/settings/shortcuts'

const ev = (o: Record<string, unknown>) =>
  ({ key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o }) as never

describe('eventToAccelerator', () => {
  it('records cmd+shift+k on mac', () => {
    expect(eventToAccelerator(ev({ code: 'KeyK', metaKey: true, shiftKey: true }), 'darwin')).toEqual({ kind: 'ok', accelerator: 'Shift+CmdOrCtrl+K' })
  })
  it('maps ctrl on windows to CmdOrCtrl', () => {
    expect(eventToAccelerator(ev({ code: 'Digit1', ctrlKey: true }), 'win32')).toEqual({ kind: 'ok', accelerator: 'CmdOrCtrl+1' })
  })
  it('keeps real Ctrl distinct on mac', () => {
    expect(eventToAccelerator(ev({ code: 'Tab', ctrlKey: true }), 'darwin')).toEqual({ kind: 'ok', accelerator: 'Ctrl+Tab' })
  })
  it('rejects bare keys and option-only combos', () => {
    expect(eventToAccelerator(ev({ code: 'KeyK' }), 'darwin').kind).toBe('error')
    expect(eventToAccelerator(ev({ code: 'KeyK', altKey: true, shiftKey: true }), 'darwin').kind).toBe('error')
  })
  it('waits on modifiers, cancels on Escape', () => {
    expect(eventToAccelerator(ev({ code: 'MetaLeft', metaKey: true }), 'darwin').kind).toBe('pending')
    expect(eventToAccelerator(ev({ code: 'Escape' }), 'darwin').kind).toBe('cancel')
  })
  it('handles punctuation and arrows', () => {
    expect(eventToAccelerator(ev({ code: 'BracketLeft', metaKey: true }), 'darwin')).toEqual({ kind: 'ok', accelerator: 'CmdOrCtrl+[' })
    expect(eventToAccelerator(ev({ code: 'ArrowDown', metaKey: true, altKey: true }), 'darwin')).toEqual({ kind: 'ok', accelerator: 'Alt+CmdOrCtrl+Down' })
  })
  it('rejects unknown keys', () => {
    expect(eventToAccelerator(ev({ code: 'IntlRo', metaKey: true }), 'darwin').kind).toBe('error')
  })
})

describe('formatAccelerator', () => {
  it('uses glyphs on mac in system order', () => {
    expect(formatAcceleratorText('Alt+Shift+CmdOrCtrl+Down', 'darwin')).toBe('⌥⇧⌘↓')
    expect(formatAcceleratorText('Ctrl+Tab', 'darwin')).toBe('⌃⇥')
    expect(formatAccelerator('CmdOrCtrl+Shift+T', 'darwin')).toEqual(['⇧', '⌘', 'T'])
  })
  it('uses words elsewhere', () => {
    expect(formatAcceleratorText('CmdOrCtrl+Shift+T', 'win32')).toBe('Ctrl+Shift+T')
  })
  it('is empty for unbound', () => {
    expect(formatAccelerator('', 'darwin')).toEqual([])
  })
})

describe('conflicts', () => {
  it('canonicalises equivalent spellings', () => {
    expect(canonicalAccelerator('Cmd+S', 'darwin')).toBe(canonicalAccelerator('CmdOrCtrl+S', 'darwin'))
    expect(canonicalAccelerator('Shift+CmdOrCtrl+M', 'darwin')).toBe(canonicalAccelerator('CmdOrCtrl+Shift+M', 'darwin'))
  })
  it('finds the other command using a combo', () => {
    expect(findConflict(DEFAULT_SHORTCUTS, 'tab.lock', 'CmdOrCtrl+T', 'darwin')).toBe('tab.new')
  })
  it('ignores itself and unbound commands', () => {
    expect(findConflict(DEFAULT_SHORTCUTS, 'tab.new', 'CmdOrCtrl+T', 'darwin')).toBeNull()
    expect(findConflict({ ...DEFAULT_SHORTCUTS, 'tab.new': '' }, 'tab.lock', 'CmdOrCtrl+T', 'darwin')).toBeNull()
  })
  it('default shortcuts have no conflicts', () => {
    for (const [id, acc] of Object.entries(DEFAULT_SHORTCUTS)) expect(findConflict(DEFAULT_SHORTCUTS, id, acc, 'darwin'), id).toBeNull()
  })
  it('builds the unbind patch', () => {
    expect(assignShortcutPatch('tab.lock', 'CmdOrCtrl+T', 'tab.new')).toEqual({ shortcuts: { 'tab.lock': 'CmdOrCtrl+T', 'tab.new': '' } })
    expect(assignShortcutPatch('tab.lock', 'CmdOrCtrl+K', null)).toEqual({ shortcuts: { 'tab.lock': 'CmdOrCtrl+K' } })
  })
})
