import { describe, expect, it } from 'vitest'
import { COMMAND_IDS, COMMANDS, DEFAULT_SHORTCUTS } from '../../src/shared/commands'

const MODS = new Set(['CmdOrCtrl', 'Cmd', 'Command', 'Ctrl', 'Control', 'Alt', 'Option', 'Shift'])
const parts = (acc: string) => acc.split('+')
const mods = (acc: string) => parts(acc).filter((p) => MODS.has(p))
const key = (acc: string) => parts(acc).filter((p) => !MODS.has(p))
/** Canonical form: order-independent. */
const canon = (acc: string) => [...mods(acc)].sort().join('+') + '+' + key(acc).join('')

/** macOS (and common OS) shortcuts a browser must never claim. */
const SYSTEM = ['CmdOrCtrl+Q', 'CmdOrCtrl+H', 'CmdOrCtrl+M', 'Ctrl+Tab'.replace('Ctrl', 'Cmd') /* ⌘Tab */, 'CmdOrCtrl+Space', 'Alt+CmdOrCtrl+Escape', 'CmdOrCtrl+`']
const sys = new Set(SYSTEM.map(canon))
/** Known pre-existing overlap: Snooze (⌥⌘H) shares its key with the macOS "Hide Others" menu role. */
const KNOWN_EXISTING = new Set(['tab.snooze'])

describe('shortcut defaults', () => {
  it('every default has ⌘/Ctrl or ⌥ plus another key (never a bare or Shift-only key)', () => {
    for (const id of COMMAND_IDS) {
      const acc = DEFAULT_SHORTCUTS[id]
      const m = mods(acc)
      expect(key(acc), `${id} (${acc}) needs exactly one non-modifier key`).toHaveLength(1)
      const strong = m.some((x) => ['CmdOrCtrl', 'Cmd', 'Command', 'Ctrl', 'Control', 'Alt', 'Option'].includes(x))
      expect(strong, `${id} (${acc}) needs ⌘/Ctrl or ⌥`).toBe(true)
    }
  })

  it('no two commands share a default', () => {
    const seen = new Map<string, string>()
    for (const id of COMMAND_IDS) {
      const c = canon(DEFAULT_SHORTCUTS[id])
      expect(seen.has(c), `${id} collides with ${seen.get(c)} on ${DEFAULT_SHORTCUTS[id]}`).toBe(false)
      seen.set(c, id)
    }
  })

  it('none claims a macOS system shortcut (⌘Q ⌘H ⌘M ⌘Tab ⌘Space …)', () => {
    for (const id of COMMAND_IDS) {
      if (KNOWN_EXISTING.has(id)) continue
      expect(sys.has(canon(DEFAULT_SHORTCUTS[id])), `${id} (${DEFAULT_SHORTCUTS[id]}) is a system shortcut`).toBe(false)
    }
  })

  it('the Sigma-style sidebar commands are present with those defaults', () => {
    expect(COMMANDS['space.quickSearch'].accelerator).toBe('Alt+CmdOrCtrl+K')
    expect(COMMANDS['extensions.passwordManager'].accelerator).toBe('Shift+CmdOrCtrl+L')
    expect(COMMANDS['space.new'].accelerator).toBe('Alt+CmdOrCtrl+N')
    expect(COMMANDS['folder.new'].accelerator).toBe('Alt+Shift+CmdOrCtrl+N')
  })
})
