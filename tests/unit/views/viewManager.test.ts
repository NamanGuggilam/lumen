import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ WebContentsView: class {} }))

import { ViewManager } from '../../../src/main/views/viewManager'

class FakeWC extends EventEmitter {
  destroyed = false
  url: string
  scroll: [number, number] = [0, 0]
  js: string[] = []
  focused = 0
  hang = false
  fail = false
  constructor(url: string) {
    super()
    this.url = url
  }
  getURL() {
    return this.url
  }
  isDestroyed() {
    return this.destroyed
  }
  focus() {
    this.focused++
  }
  executeJavaScript(code: string): Promise<unknown> {
    this.js.push(code)
    if (this.hang) return new Promise(() => {})
    if (this.fail) return Promise.reject(new Error('nope'))
    if (code.startsWith('[scrollX')) return Promise.resolve(this.scroll)
    return Promise.resolve()
  }
}

function setup() {
  const wcs = new Map<string, FakeWC[]>()
  const parent = { addChildView: vi.fn(), removeChildView: vi.fn() }
  const factory = vi.fn((id: string, tab: { url: string }) => {
    const wc = new FakeWC(tab.url)
    wcs.set(id, [...(wcs.get(id) ?? []), wc])
    const view = { setBounds: vi.fn(), setBorderRadius: vi.fn(), setVisible: vi.fn() }
    return { id, wc, view, runtime: { crashed: false }, destroy: () => (wc.destroyed = true) }
  })
  const vm = new ViewManager(parent as never, {} as never, factory as never)
  const tab = (id: string, url = 'https://x.test/') => ({ id, url }) as never
  return { vm, parent, wcs, tab }
}

describe('ViewManager scroll save/restore', () => {
  it('captures scroll, marks suspended, restores once after the same URL loads', async () => {
    const { vm, wcs, tab } = setup()
    vm.ensureLive(tab('a'), 'p')
    wcs.get('a')![0]!.scroll = [10, 420.4]
    await vm.discard('a', { saveScroll: true })
    expect(vm.isLive('a')).toBe(false)
    expect(vm.wasSuspended('a')).toBe(true)

    vm.ensureLive(tab('a'), 'p')
    expect(vm.wasSuspended('a')).toBe(false)
    const wc2 = wcs.get('a')![1]!
    wc2.emit('did-finish-load')
    expect(wc2.js).toEqual(['window.scrollTo(10, 420)'])
    wc2.emit('did-finish-load')
    expect(wc2.js).toHaveLength(1)
  })

  it('does not restore when a different URL loaded', async () => {
    const { vm, wcs, tab } = setup()
    vm.ensureLive(tab('a'), 'p')
    wcs.get('a')![0]!.scroll = [0, 300]
    await vm.discard('a', { saveScroll: true })
    vm.ensureLive(tab('a'), 'p')
    const wc2 = wcs.get('a')![1]!
    wc2.url = 'https://other.test/'
    wc2.emit('did-finish-load')
    expect(wc2.js).toEqual([])
  })

  it('skips restore for a page at the top', async () => {
    const { vm, wcs, tab } = setup()
    vm.ensureLive(tab('a'), 'p')
    await vm.discard('a', { saveScroll: true })
    vm.ensureLive(tab('a'), 'p')
    wcs.get('a')![1]!.emit('did-finish-load')
    expect(wcs.get('a')![1]!.js).toEqual([])
  })

  it('still discards when capture fails or times out', async () => {
    vi.useFakeTimers()
    try {
      const { vm, wcs, tab } = setup()
      vm.ensureLive(tab('a'), 'p')
      wcs.get('a')![0]!.fail = true
      await vm.discard('a', { saveScroll: true })
      expect(vm.isLive('a')).toBe(false)

      vm.ensureLive(tab('b'), 'p')
      wcs.get('b')![0]!.hang = true
      const p = vm.discard('b', { saveScroll: true })
      await vi.advanceTimersByTimeAsync(1000)
      await p
      expect(vm.isLive('b')).toBe(false)
      expect(wcs.get('b')![0]!.destroyed).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('plain discard saves nothing and is synchronous', () => {
    const { vm, wcs, tab } = setup()
    vm.ensureLive(tab('a'), 'p')
    void vm.discard('a')
    expect(vm.isLive('a')).toBe(false)
    expect(vm.wasSuspended('a')).toBe(false)
    expect(wcs.get('a')![0]!.js).toEqual([])
  })

  it('leaves a tab alone if it was shown while capturing', async () => {
    const { vm, wcs, tab } = setup()
    const lt = vm.ensureLive(tab('a'), 'p')
    const p = vm.discard('a', { saveScroll: true })
    vm.show([{ id: 'a', rect: { x: 0, y: 0, width: 1, height: 1 } }])
    await p
    expect(vm.isLive('a')).toBe(true)
    expect(lt.wc.isDestroyed()).toBe(false)
    expect(wcs.get('a')).toHaveLength(1)
  })
})

describe('ViewManager panes', () => {
  const r = (x: number) => ({ x, y: 0, width: 100, height: 100 })
  it('attaches 3 panes with bounds and radius, detaches the rest, focuses', () => {
    const { vm, parent, tab } = setup()
    for (const id of ['a', 'b', 'c', 'd']) vm.ensureLive(tab(id), 'p')
    vm.show([{ id: 'a', rect: r(0) }, { id: 'b', rect: r(108) }, { id: 'c', rect: r(216) }], 9)
    expect(parent.addChildView).toHaveBeenCalledTimes(3)
    expect(vm.get('b')!.view.setBounds).toHaveBeenCalledWith(r(108))
    expect(vm.get('c')!.view.setBorderRadius).toHaveBeenCalledWith(9)
    vm.focus('b')
    expect((vm.get('b')!.wc as unknown as FakeWC).focused).toBe(1)
    vm.focus('d') // not shown
    expect((vm.get('d')!.wc as unknown as FakeWC).focused).toBe(0)
    vm.show([{ id: 'a', rect: r(0) }], 9)
    expect(parent.removeChildView).toHaveBeenCalledTimes(2)
  })
})
