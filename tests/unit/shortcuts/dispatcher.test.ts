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

describe('ShortcutDispatcher page-first commands (macOS)', () => {
  it('⌘F, ⌘G, ⌘P and ⇧⌘C reach a web page first (Google Docs opens its own find); the Menu runs them if unhandled', () => {
    const { d, ran } = setup(() => false)
    const page = new EventEmitter()
    d.attach(page as never, { page: true })
    expect(press(page, 'KeyF', { meta: true })).toBe(false)
    expect(press(page, 'KeyG', { meta: true })).toBe(false)
    expect(press(page, 'KeyG', { meta: true, shift: true })).toBe(false)
    expect(press(page, 'KeyP', { meta: true })).toBe(false)
    expect(press(page, 'KeyC', { meta: true, shift: true })).toBe(false)
    expect(ran).toEqual([])
  })
  it("Lumen's own shortcuts stay browser-first in a page (⌘T, ⌘W)", () => {
    const { d, ran } = setup(() => false)
    const page = new EventEmitter()
    d.attach(page as never, { page: true })
    expect(press(page, 'KeyT', { meta: true })).toBe(true)
    expect(press(page, 'KeyW', { meta: true })).toBe(true)
    expect(ran).toEqual(['tab.new', 'tab.close'])
  })
  it('in Lumen UI (find bar, sidebar) ⌘G still steps the find at once', () => {
    const { d, ran } = setup(() => false)
    const ui = new EventEmitter()
    d.attach(ui as never)
    expect(press(ui, 'KeyG', { meta: true })).toBe(true)
    expect(ran).toEqual(['find.next'])
  })
})
