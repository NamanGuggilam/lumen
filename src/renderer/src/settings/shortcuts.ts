/**
 * Pure shortcut logic for the Settings page: key event -> accelerator,
 * accelerator -> display glyphs, conflict detection.
 */
import { parseAccelerator } from '../../../shared/accelerator'
import { COMMANDS, COMMAND_IDS, type CommandId } from '../../../shared/commands'

export interface KeyEventLike {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export type RecordResult =
  | { kind: 'pending' } // only modifiers so far
  | { kind: 'cancel' } // Escape
  | { kind: 'error'; message: string }
  | { kind: 'ok'; accelerator: string }

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
}

const MODIFIER_CODES = /^(Meta|Control|Alt|Shift)(Left|Right)$/

export const NEEDS_MODIFIER_MESSAGE = 'Include ⌘ or Ctrl so it does not clash with typing.'

function keyFromCode(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]!
  m = /^Digit([0-9])$/.exec(code)
  if (m) return m[1]!
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  return CODE_TO_KEY[code] ?? null
}

/** Turn a keydown into a stored accelerator ("Alt+CmdOrCtrl+S"), or say why not. */
export function eventToAccelerator(e: KeyEventLike, platform: string): RecordResult {
  if (e.code === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) return { kind: 'cancel' }
  if (MODIFIER_CODES.test(e.code)) return { kind: 'pending' }
  const key = keyFromCode(e.code)
  if (!key) return { kind: 'error', message: 'That key cannot be used in a shortcut.' }
  const isMac = platform === 'darwin'
  const isFn = /^F\d+$/.test(key)
  const primary = isMac ? e.metaKey || e.ctrlKey : e.ctrlKey
  if (!primary && !isFn) return { kind: 'error', message: NEEDS_MODIFIER_MESSAGE }
  const parts: string[] = []
  if (isMac && e.ctrlKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('CmdOrCtrl')
  if (!isMac && e.metaKey) parts.push('Super')
  parts.push(key)
  const accelerator = parts.join('+')
  if (!parseAccelerator(accelerator, platform)) return { kind: 'error', message: 'That combination is not supported.' }
  return { kind: 'ok', accelerator }
}

const MAC_KEYS: Record<string, string> = {
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Enter: '↩',
  Backspace: '⌫',
  Delete: '⌦',
  Tab: '⇥',
  Space: 'Space',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
}

/** Display parts: ["⌥", "⌘", "S"] on mac; ["Alt", "Ctrl", "S"] elsewhere. */
export function formatAccelerator(accel: string, platform: string): string[] {
  if (!accel) return []
  const isMac = platform === 'darwin'
  const p = parseAccelerator(accel, platform)
  if (!p) return [accel]
  const key = accel.endsWith('++') ? '+' : accel.split('+').filter(Boolean).pop()!
  const shown = isMac ? (MAC_KEYS[key] ?? key.toUpperCase()) : key.length === 1 ? key.toUpperCase() : key
  const mods: string[] = []
  if (isMac) {
    if (p.control) mods.push('⌃')
    if (p.alt) mods.push('⌥')
    if (p.shift) mods.push('⇧')
    if (p.meta) mods.push('⌘')
  } else {
    if (p.control) mods.push('Ctrl')
    if (p.alt) mods.push('Alt')
    if (p.shift) mods.push('Shift')
    if (p.meta) mods.push('Super')
  }
  return [...mods, shown]
}

/** One-string form: "⌥⌘S" on mac, "Alt+Ctrl+S" elsewhere. */
export function formatAcceleratorText(accel: string, platform: string): string {
  const parts = formatAccelerator(accel, platform)
  return platform === 'darwin' ? parts.join('') : parts.join('+')
}

/** Canonical identity of a binding, so "CmdOrCtrl+S" and "Cmd+S" compare equal on mac. */
export function canonicalAccelerator(accel: string, platform: string): string | null {
  const p = parseAccelerator(accel, platform)
  if (!p) return null
  return `${p.meta ? 'M' : ''}${p.control ? 'C' : ''}${p.alt ? 'A' : ''}${p.shift ? 'S' : ''}:${p.code}`
}

/** The other command already using this accelerator, if any. */
export function findConflict(
  shortcuts: Record<string, string>,
  id: string,
  accel: string,
  platform: string,
): CommandId | null {
  const want = canonicalAccelerator(accel, platform)
  if (!want) return null
  for (const other of COMMAND_IDS) {
    if (other === id) continue
    const bound = shortcuts[other]
    if (bound && canonicalAccelerator(bound, platform) === want) return other
  }
  return null
}

export function commandLabel(id: CommandId): string {
  return COMMANDS[id].label
}

/**
 * Patch that gives `accel` to `id`; when `conflict` is set, that command is unbound ('').
 * Used by "Use anyway (unbind the other)".
 */
export function assignShortcutPatch(id: string, accel: string, conflict: string | null): { shortcuts: Record<string, string> } {
  const shortcuts: Record<string, string> = { [id]: accel }
  if (conflict) shortcuts[conflict] = ''
  return { shortcuts }
}
