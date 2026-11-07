import { describe, expect, it } from 'vitest'
import { COMMAND_IDS } from '../../../src/shared/commands'
import { DEFAULT_SETTINGS, SettingsSchema } from '../../../src/shared/settings'
import { REGISTRY, REGISTRY_BY_ID } from '../../../src/renderer/src/settings/registry'
import { describeLeaf, leafPaths } from '../../../src/renderer/src/settings/schemaPaths'
import { getAt } from '../../../src/renderer/src/settings/patch'

const paths = leafPaths().filter((p) => p !== 'version')

describe('settings registry coverage', () => {
  it('finds the schema leaves', () => {
    expect(paths).toContain('appearance.glass.blur')
    expect(paths).toContain('shortcuts.tab.new')
    expect(paths.length).toBeGreaterThan(60)
  })

  it('has a registry entry for every schema leaf (except version)', () => {
    const missing = paths.filter((p) => !REGISTRY_BY_ID.has(p))
    expect(missing).toEqual([])
  })

  it('has no registry entries for paths that no longer exist', () => {
    const known = new Set(paths)
    expect(REGISTRY.map((e) => e.id).filter((id) => !known.has(id))).toEqual([])
  })

  it('has unique ids', () => {
    expect(new Set(REGISTRY.map((e) => e.id)).size).toBe(REGISTRY.length)
  })

  it('covers every command id', () => {
    for (const id of COMMAND_IDS) {
      const e = REGISTRY_BY_ID.get(`shortcuts.${id}`)
      expect(e, id).toBeDefined()
      expect(e!.control).toEqual({ kind: 'shortcut', command: id })
    }
  })

  it('every entry has copy and resolves in the defaults', () => {
    for (const e of REGISTRY) {
      expect(e.label.length, e.id).toBeGreaterThan(1)
      expect(e.description.length, e.id).toBeGreaterThan(1)
      expect(getAt(DEFAULT_SETTINGS, e.id), e.id).not.toBeUndefined()
    }
  })

  it('option controls offer exactly the schema enum values, all labelled', () => {
    for (const e of REGISTRY) {
      if (e.control.kind !== 'segmented' && e.control.kind !== 'select' && e.control.kind !== 'appIcon') continue
      const info = describeLeaf(e.id)!
      expect(e.control.options.map((o) => o.value), e.id).toEqual(info.options)
      for (const o of e.control.options) expect(o.label, `${e.id}:${o.value}`).not.toBe(o.value)
    }
  })

  it('slider ranges stay inside the schema bounds and contain the default', () => {
    for (const e of REGISTRY) {
      if (e.control.kind !== 'slider') continue
      const info = describeLeaf(e.id)!
      expect(info.type, e.id).toBe('number')
      if (info.min !== undefined) expect(e.control.min, e.id).toBeGreaterThanOrEqual(info.min)
      if (info.max !== undefined) expect(e.control.max, e.id).toBeLessThanOrEqual(info.max)
      const def = getAt(DEFAULT_SETTINGS, e.id)
      if (typeof def === 'number') {
        expect(def, e.id).toBeGreaterThanOrEqual(e.control.min)
        expect(def, e.id).toBeLessThanOrEqual(e.control.max)
      } else expect(e.control.neverLabel, e.id).toBeDefined()
    }
  })
})

describe('multi-select controls', () => {
  it('panels.musicServices offers exactly the schema values, all labelled', () => {
    const e = REGISTRY_BY_ID.get('panels.musicServices')!
    expect(e.control.kind).toBe('multi')
    const el = (SettingsSchema.shape.panels as any).unwrap().shape.musicServices
    const values = SettingsSchema.shape.panels.parse({ musicServices: ['spotify', 'youtube-music', 'apple-music', 'soundcloud', 'custom'] }).musicServices
    expect(el).toBeDefined()
    expect((e.control as { options: { value: string; label: string }[] }).options.map((o) => o.value)).toEqual(values)
    for (const o of (e.control as { options: { value: string; label: string }[] }).options) expect(o.label).not.toBe(o.value)
  })
})
