/**
 * Pure helpers that read the zod settings schema: every leaf path and a small
 * description of each leaf (type, bounds, enum values). The registry derives
 * what it can from here; the coverage test uses `leafPaths`.
 */
import { SettingsSchema } from '../../../shared/settings'

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyZod = any

export interface LeafInfo {
  type: 'number' | 'string' | 'boolean' | 'enum' | 'array' | 'union' | 'literal' | 'other'
  nullable: boolean
  min?: number
  max?: number
  options?: string[]
  /** Array elements are strings. */
  stringArray?: boolean
}

/** Strip default / prefault / optional wrappers. Reports whether a nullable wrapper was seen. */
function unwrap(schema: AnyZod): { schema: AnyZod; nullable: boolean } {
  let s = schema
  let nullable = false
  for (;;) {
    const t = s?._zod?.def?.type
    if (t === 'default' || t === 'prefault' || t === 'optional') s = s._zod.def.innerType
    else if (t === 'nullable') {
      nullable = true
      s = s._zod.def.innerType
    } else return { schema: s, nullable }
  }
}

const defType = (s: AnyZod): string => s?._zod?.def?.type

function walk(schema: AnyZod, prefix: string, out: string[]): void {
  const { schema: s } = unwrap(schema)
  if (defType(s) === 'object') {
    for (const [key, child] of Object.entries<AnyZod>(s.shape)) walk(child, prefix ? `${prefix}.${key}` : key, out)
  } else out.push(prefix)
}

/** Every leaf path of the schema, dot-joined (shortcut ids contain dots: "shortcuts.tab.new"). */
export function leafPaths(schema: AnyZod = SettingsSchema): string[] {
  const out: string[] = []
  walk(schema, '', out)
  return out
}

function leafSchema(path: string): AnyZod | null {
  // Shortcut command ids contain dots, so peel the section off first.
  const parts = path.startsWith('shortcuts.') ? ['shortcuts', path.slice('shortcuts.'.length)] : path.split('.')
  let cur: AnyZod = SettingsSchema
  for (const part of parts) {
    const { schema: s } = unwrap(cur)
    if (defType(s) !== 'object' || !(part in s.shape)) return null
    cur = s.shape[part]
  }
  return cur
}

export function describeLeaf(path: string): LeafInfo | null {
  const raw = leafSchema(path)
  if (!raw) return null
  const { schema: s, nullable } = unwrap(raw)
  const t = defType(s)
  if (t === 'number') {
    const min = typeof s.minValue === 'number' && Number.isFinite(s.minValue) ? s.minValue : undefined
    const max = typeof s.maxValue === 'number' && Number.isFinite(s.maxValue) ? s.maxValue : undefined
    return { type: 'number', nullable, min, max }
  }
  if (t === 'enum') return { type: 'enum', nullable, options: Object.values<string>(s._zod.def.entries) }
  if (t === 'array') return { type: 'array', nullable, stringArray: defType(s._zod.def.element) === 'string' }
  if (t === 'string' || t === 'boolean' || t === 'union' || t === 'literal') return { type: t, nullable }
  return { type: 'other', nullable }
}
