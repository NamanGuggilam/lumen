import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'
import { ShortcutDispatcher } from '../../../src/main/shortcuts'
import type { CommandId } from '../../../src/shared/commands'

function press(wc: EventEmitter, code: string, mods: { meta?: boolean; shift?: boolean } = {}) {
  let prevented = false
  const input = { type: 'keyDown', code, key: code, meta: !!mods.meta, control: false, shift: !!mods.shift, alt: false, isAutoRepeat: false }
  wc.emit('before-input-event', { preventDefault: () => (prevented = true) }, input)
  return prevented
}

function setup(contextOk: (wc: unknown) => boolean) {
  const ran: CommandId[] = []
  const d = new ShortcutDispatcher('darwin', (id) => ran.push(id))
  d.setBindings(DEFAULT_SETTINGS.shortcuts as Record<CommandId, string>)
  d.setContextCheck((_id, wc) => contextOk(wc))
  return { d, ran }
}

describe('ShortcutDispatcher context commands', () => {
  it('⌘↩ passes through to a normal page untouched (web apps keep their own ⌘↩)', () => {
    const { d, ran } = setup(() => false)
    const page = new EventEmitter()
    d.attach(page as never)
    expect(press(page, 'Enter', { meta: true })).toBe(false)
    expect(ran).toEqual([])
  })

  it('⌘↩ inside the Peek page expands Peek', () => {
    const peekWc = new EventEmitter()
    const { d, ran } = setup((wc) => wc === peekWc)
    d.attach(peekWc as never)
    expect(press(peekWc, 'Enter', { meta: true })).toBe(true)
    expect(ran).toEqual(['peek.expand'])
  })

  it('ordinary shortcuts still fire everywhere', () => {
    const { d, ran } = setup(() => false)
    const page = new EventEmitter()
    d.attach(page as never)
    expect(press(page, 'KeyT', { meta: true })).toBe(true)
    expect(ran).toEqual(['tab.new'])
  })
})
