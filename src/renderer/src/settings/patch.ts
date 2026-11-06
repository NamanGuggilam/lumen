/** Pure helpers for addressing settings by dot path and building minimal patches. */
import type { DeepPartial, Settings } from '../../../shared/settings'

/** "shortcuts.tab.new" -> ['shortcuts', 'tab.new'] (command ids contain dots). */
export function splitPath(path: string): string[] {
  return path.startsWith('shortcuts.') ? ['shortcuts', path.slice('shortcuts.'.length)] : path.split('.')
}

export function getAt(obj: unknown, path: string): unknown {
  let cur: unknown = obj
  for (const part of splitPath(path)) {
    if (cur && typeof cur === 'object') cur = (cur as Record<string, unknown>)[part]
    else return undefined
  }
  return cur
}

/** The smallest patch that sets one path: { appearance: { glass: { blur: 12 } } }. */
export function buildPatch(path: string, value: unknown): DeepPartial<Settings> {
  const parts = splitPath(path)
  let out: unknown = value
  for (let i = parts.length - 1; i >= 0; i--) out = { [parts[i]!]: out }
  return out as DeepPartial<Settings>
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => valuesEqual(v, b[i]))
  return false
}

export function isDefault(settings: Settings, defaults: Settings, path: string): boolean {
  return valuesEqual(getAt(settings, path), getAt(defaults, path))
}
