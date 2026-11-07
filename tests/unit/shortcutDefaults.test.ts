import { describe, expect, it } from 'vitest'
import { COMMAND_IDS, COMMANDS, DEFAULT_SHORTCUTS } from '../../src/shared/commands'

const MODS = new Set(['CmdOrCtrl', 'Cmd', 'Command', 'Ctrl', 'Control', 'Alt', 'Option', 'Shift'])
const parts = (acc: string) => acc.split('+')
const mods = (acc: string) => parts(acc).filter((p) => MODS.has(p))
const key = (acc: string) => parts(acc).filter((p) => !MODS.has(p))
/** Canonical form: order-independent. */
const canon = (acc: string) => [...mods(acc)].sort().join('+') + '+' + key(acc).join('')

/** macOS (and common OS) shortcuts a browser must never claim. */
const SYSTEM = [
  'CmdOrCtrl+Q', 'CmdOrCtrl+H', 'Alt+CmdOrCtrl+H' /* Hide Others */, 'CmdOrCtrl+M', 'Alt+CmdOrCtrl+M', 'Ctrl+Tab'.replace('Ctrl', 'Cmd') /* ⌘Tab */,
  'CmdOrCtrl+Space', 'Alt+CmdOrCtrl+Space', 'Ctrl+CmdOrCtrl+Space' /* emoji */, 'Ctrl+CmdOrCtrl+Q' /* lock screen */, 'Ctrl+CmdOrCtrl+F' /* full screen */,
  'Alt+CmdOrCtrl+Escape', 'CmdOrCtrl+`', 'Shift+CmdOrCtrl+3', 'Shift+CmdOrCtrl+4', 'Shift+CmdOrCtrl+5', 'Shift+CmdOrCtrl+/' /* Help */, 'Alt+CmdOrCtrl+D' /* Dock */,
]
const sys = new Set(SYSTEM.map(canon))
const KNOWN_EXISTING = new Set<string>()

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

describe('v17 migration', () => {
  it('moves the old Snooze default off ⌥⌘H, keeps custom bindings', async () => {
    const { loadSettings } = await import('../../src/shared/settings')
    expect(loadSettings({ version: 16, shortcuts: { 'tab.snooze': 'Alt+CmdOrCtrl+H' } }).shortcuts['tab.snooze']).toBe('Alt+Shift+CmdOrCtrl+H')
    expect(loadSettings({ version: 16, shortcuts: { 'tab.snooze': 'Alt+CmdOrCtrl+J' } }).shortcuts['tab.snooze']).toBe('Alt+CmdOrCtrl+J')
  })
})

describe('v21 migration (sidebar feel)', () => {
  it('slows a too-fast open slide, trims the hide delay default, keeps the close slide', async () => {
    const { loadSettings } = await import('../../src/shared/settings')
    const s = loadSettings({ version: 17, edges: { openMs: 60, closeMs: 60, hideDelayMs: 150 } })
    expect(s.edges).toMatchObject({ openMs: 220, closeMs: 60, hideDelayMs: 320 })
    expect(loadSettings({ version: 20, edges: { openMs: 300, hideDelayMs: 500 } }).edges).toMatchObject({ openMs: 300, hideDelayMs: 500 })
  })
})

describe('v22 migration (quicker sensing, right panel close)', () => {
  it('moves the resting delay and hot zone defaults, adds rightPanel.closeMs, keeps custom values', async () => {
    const { loadSettings } = await import('../../src/shared/settings')
    const s = loadSettings({ version: 17, edges: { revealDelayMs: 100, hotZonePx: 6, closeMs: 60 } })
    expect(s.edges).toMatchObject({ revealDelayMs: 40, hotZonePx: 10, closeMs: 60 })
    expect(s.rightPanel.closeMs).toBe(180)
    expect(loadSettings({ version: 21, edges: { revealDelayMs: 250, hotZonePx: 20 } }).edges).toMatchObject({ revealDelayMs: 250, hotZonePx: 20 })
  })
})
