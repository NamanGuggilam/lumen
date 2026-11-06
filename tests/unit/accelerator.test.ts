import { describe, expect, it } from 'vitest'
import { matchesAccelerator, parseAccelerator, type KeyInput } from '../../src/shared/accelerator'
import { COMMAND_IDS, DEFAULT_SHORTCUTS } from '../../src/shared/commands'

const key = (code: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key: '',
  code,
  meta: false,
  control: false,
  shift: false,
  alt: false,
  ...mods,
})

describe('accelerators', () => {
  it('parses every default shortcut on every platform', () => {
    for (const platform of ['darwin', 'win32', 'linux'])
      for (const id of COMMAND_IDS) expect(parseAccelerator(DEFAULT_SHORTCUTS[id], platform), `${id}@${platform}`).not.toBeNull()
  })

  it('CmdOrCtrl is ⌘ on mac and Ctrl elsewhere', () => {
    const mac = parseAccelerator('CmdOrCtrl+L', 'darwin')!
    const win = parseAccelerator('CmdOrCtrl+L', 'win32')!
    expect(matchesAccelerator(key('KeyL', { meta: true }), mac)).toBe(true)
    expect(matchesAccelerator(key('KeyL', { control: true }), mac)).toBe(false)
    expect(matchesAccelerator(key('KeyL', { control: true }), win)).toBe(true)
    expect(matchesAccelerator(key('KeyL', { meta: true }), win)).toBe(false)
  })

  it('requires exact modifiers', () => {
    const a = parseAccelerator('CmdOrCtrl+Shift+T', 'linux')!
    expect(matchesAccelerator(key('KeyT', { control: true, shift: true }), a)).toBe(true)
    expect(matchesAccelerator(key('KeyT', { control: true }), a)).toBe(false)
    expect(matchesAccelerator(key('KeyT', { control: true, shift: true, alt: true }), a)).toBe(false)
  })

  it('matches punctuation by physical key', () => {
    expect(matchesAccelerator(key('BracketLeft', { meta: true }), parseAccelerator('CmdOrCtrl+[', 'darwin')!)).toBe(true)
    expect(matchesAccelerator(key('Equal', { meta: true, shift: true }), parseAccelerator('CmdOrCtrl+Shift+=', 'darwin')!)).toBe(true)
    expect(matchesAccelerator(key('Equal', { meta: true }), parseAccelerator('CmdOrCtrl+Plus', 'darwin')!)).toBe(true)
  })

  it('ignores keyUp', () => {
    expect(matchesAccelerator({ ...key('KeyL', { meta: true }), type: 'keyUp' }, parseAccelerator('Cmd+L', 'darwin')!)).toBe(false)
  })

  it('rejects junk', () => {
    expect(parseAccelerator('Hyper+L', 'darwin')).toBeNull()
    expect(parseAccelerator('CmdOrCtrl+', 'darwin')).toBeNull()
  })
})
