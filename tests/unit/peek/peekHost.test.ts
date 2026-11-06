import { describe, expect, it, vi } from 'vitest'
import { PeekHost, type PeekExpandEvent, type PeekView, type PeekViewEvents } from '../../../src/main/peek/peekHost'
import { peekRect } from '../../../src/main/peek/geometry'
import { ModifierTracker, shouldPeek, type PeekIntentInput } from '../../../src/main/peek/triggers'

function setup() {
  const views: (PeekView & { events: PeekViewEvents; url: string; calls: string[]; bounds: unknown[] })[] = []
  const expands: PeekExpandEvent[] = []
  const onChange = vi.fn()
  const host = new PeekHost(
    (url, _p, events) => {
      const calls: string[] = []
      const bounds: unknown[] = []
      const v = {
        view: {} as never,
        wc: { id: views.length } as never,
        events,
        url,
        calls,
        bounds,
        setBounds: (r: unknown) => void bounds.push(r),
        setBorderRadius: () => {},
        setVisible: () => {},
        release: () => void calls.push('release'),
        destroy: () => void calls.push('destroy'),
      }
      views.push(v)
      return v
    },
    { onChange, onExpand: (e) => expands.push(e) },
    { radius: 14 },
  )
  return { host, views, expands, onChange }
}
const content = { x: 0, y: 0, width: 1000, height: 700 }

describe('PeekHost', () => {
  it('opens, reports state and tracks page metadata', () => {
    const { host, views } = setup()
    expect(host.state()).toBeNull()
    expect(host.open('https://www.example.com/a', 'tab1', 'persist:s1')).toBe(true)
    host.layout(content)
    views[0]!.events.onTitle('Hello')
    views[0]!.events.onFavicon('https://example.com/f.png')
    views[0]!.events.onUrl('https://www.example.com/b')
    const s = host.state()!
    expect(s).toMatchObject({ title: 'Hello', url: 'https://www.example.com/b', domain: 'example.com', openerTabId: 'tab1', phase: 'open' })
    expect(s.cardRect).toEqual(peekRect(content))
    expect(s.barRect!.width).toBe(s.cardRect!.width)
    expect(host.webContents()).toBe(views[0]!.wc)
  })
  it('rejects non-http urls', () => {
    const { host, views } = setup()
    expect(host.open('javascript:alert(1)', 't', 'p')).toBe(false)
    expect(host.open('file:///etc/passwd', 't', 'p')).toBe(false)
    expect(views).toHaveLength(0)
  })
  it('replaces an open peek and destroys the old view', () => {
    const { host, views } = setup()
    host.open('https://a.com', 't1', 'p')
    host.open('https://b.com', 't2', 'p')
    expect(views[0]!.calls).toEqual(['release', 'destroy'])
    expect(host.state()!.openerTabId).toBe('t2')
  })
  it('starts small when the area is known, then glides to full size', () => {
    const { host, views } = setup()
    host.layout(content)
    host.open('https://a.com', 't', 'p')
    const full = peekRect(content)
    expect((views[0]!.bounds[0] as { width: number }).width).toBeLessThan(full.width)
    host.layout(content, { duration: 200, easing: 'ease-out' })
    expect(views[0]!.bounds[1]).toEqual(full)
  })
  it('close is a two-step handshake', () => {
    const { host, views } = setup()
    host.open('https://a.com', 't', 'p')
    host.close()
    expect(host.state()!.phase).toBe('closing')
    expect(views[0]!.calls).not.toContain('destroy')
    host.finishClose()
    expect(host.state()).toBeNull()
    expect(views[0]!.calls).toContain('destroy')
    host.finishClose() // idempotent
  })
  it('expand hands the view over without destroying it', () => {
    const { host, views, expands } = setup()
    host.open('https://a.com', 'tab9', 'persist:x')
    views[0]!.events.onTitle('T')
    host.expand('split')
    expect(expands).toHaveLength(1)
    expect(expands[0]).toMatchObject({ target: 'split', openerTabId: 'tab9', partition: 'persist:x', title: 'T', url: 'https://a.com' })
    expect(expands[0]!.view).toBe(views[0])
    expect(views[0]!.calls).toEqual(['release'])
    expect(host.state()).toBeNull()
    host.expand('tab') // nothing open: no-op
    expect(expands).toHaveLength(1)
  })
  it('cannot expand while closing', () => {
    const { host, expands } = setup()
    host.open('https://a.com', 't', 'p')
    host.close()
    host.expand('tab')
    expect(expands).toHaveLength(0)
  })
})

describe('shouldPeek', () => {
  const base: PeekIntentInput = {
    kind: 'navigate',
    url: 'https://other.com/x',
    openerUrl: 'https://mine.com/',
    openerLocked: true,
    modifierDown: false,
    settings: { fromLockedTabs: true, modifierClick: true },
  }
  it('peeks cross-site navigations from locked tabs only', () => {
    expect(shouldPeek(base)).toBe(true)
    expect(shouldPeek({ ...base, url: 'https://sub.mine.com/y' })).toBe(false)
    expect(shouldPeek({ ...base, openerLocked: false })).toBe(false)
    expect(shouldPeek({ ...base, settings: { fromLockedTabs: false, modifierClick: true } })).toBe(false)
    expect(shouldPeek({ ...base, url: 'mailto:a@b.c' })).toBe(false)
  })
  it('peeks cross-site new windows but not background tabs', () => {
    expect(shouldPeek({ ...base, kind: 'window', disposition: 'new-window' })).toBe(true)
    expect(shouldPeek({ ...base, kind: 'window', disposition: 'background-tab' })).toBe(false)
  })
  it('modifier click needs foreground-tab, a tracked modifier and the setting', () => {
    const w: PeekIntentInput = { ...base, openerLocked: false, kind: 'window', disposition: 'foreground-tab', modifierDown: true }
    expect(shouldPeek(w)).toBe(true)
    expect(shouldPeek({ ...w, modifierDown: false })).toBe(false)
    expect(shouldPeek({ ...w, settings: { fromLockedTabs: true, modifierClick: false } })).toBe(false)
    expect(shouldPeek({ ...w, disposition: 'background-tab' })).toBe(false)
  })
})

describe('ModifierTracker', () => {
  it('requires cmd+shift on mac, once, and within the window', () => {
    let t = 1000
    const m = new ModifierTracker(true, () => t, 1500)
    expect(m.consume()).toBe(false) // never saw events
    m.onMouse({ type: 'mouseDown', modifiers: ['meta', 'shift'] })
    expect(m.consume()).toBe(true)
    expect(m.consume()).toBe(false)
    m.onMouse({ type: 'mouseDown', modifiers: ['meta', 'shift'] })
    t += 2000
    expect(m.consume()).toBe(false)
    m.onMouse({ type: 'mouseDown', modifiers: ['meta'] })
    expect(m.consume()).toBe(false)
    m.onMouse({ type: 'mouseDown', modifiers: ['control', 'shift'] })
    expect(m.consume()).toBe(false)
  })
  it('uses ctrl+shift elsewhere', () => {
    const m = new ModifierTracker(false, () => 1)
    m.onMouse({ type: 'mouseDown', modifiers: ['control', 'shift'] })
    expect(m.consume()).toBe(true)
  })
})
