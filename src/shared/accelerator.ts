/**
 * Match an Electron `before-input-event` Input against an accelerator string
 * like "CmdOrCtrl+Shift+T". Uses physical key codes so it is layout-independent
 * for punctuation (e.g. ⌘= works whether or not Shift turns it into "+").
 */
export interface KeyInput {
  type: string
  key: string
  code: string
  meta: boolean
  control: boolean
  shift: boolean
  alt: boolean
}

const KEY_TO_CODE: Record<string, string> = {
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '=': 'Equal',
  '+': 'Equal',
  Plus: 'Equal',
  '-': 'Minus',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backquote',
  '\\': 'Backslash',
  Space: 'Space',
  Enter: 'Enter',
  Return: 'Enter',
  Esc: 'Escape',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
}

export interface ParsedAccelerator {
  meta: boolean
  control: boolean
  shift: boolean
  alt: boolean
  code: string
}

export function parseAccelerator(accel: string, platform: string): ParsedAccelerator | null {
  const parts = accel.split('+').filter(Boolean)
  // "CmdOrCtrl++" style: trailing '+' means the plus key.
  if (accel.endsWith('++')) parts.push('+')
  const keyPart = parts.pop()
  if (!keyPart) return null
  const isMac = platform === 'darwin'
  const out: ParsedAccelerator = { meta: false, control: false, shift: false, alt: false, code: '' }
  for (const raw of parts) {
    const m = raw.toLowerCase()
    if (m === 'cmdorctrl' || m === 'commandorcontrol') isMac ? (out.meta = true) : (out.control = true)
    else if (m === 'cmd' || m === 'command' || m === 'super' || m === 'meta') out.meta = true
    else if (m === 'ctrl' || m === 'control') out.control = true
    else if (m === 'shift') out.shift = true
    else if (m === 'alt' || m === 'option' || m === 'altgr') out.alt = true
    else return null
  }
  if (/^[a-zA-Z]$/.test(keyPart)) out.code = `Key${keyPart.toUpperCase()}`
  else if (/^[0-9]$/.test(keyPart)) out.code = `Digit${keyPart}`
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(keyPart)) out.code = keyPart
  else if (KEY_TO_CODE[keyPart]) out.code = KEY_TO_CODE[keyPart]!
  else return null
  return out
}

export function matchesAccelerator(input: KeyInput, accel: ParsedAccelerator): boolean {
  if (input.type !== 'keyDown') return false
  return (
    input.code === accel.code &&
    input.meta === accel.meta &&
    input.control === accel.control &&
    input.shift === accel.shift &&
    input.alt === accel.alt
  )
}
