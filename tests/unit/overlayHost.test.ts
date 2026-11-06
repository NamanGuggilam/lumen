import { describe, expect, it, vi } from 'vitest'
import { OverlayHost, type OverlaySurface } from '../../src/main/overlayHost'

function fakeSurface() {
  let visible = true // start visible to prove the host hides it on construction
  const s = {
    setVisible: vi.fn((v: boolean) => (visible = v)),
    getVisible: () => visible,
    bringToFront: vi.fn(),
    focus: vi.fn(),
  } satisfies OverlaySurface
  return s
}

describe('OverlayHost', () => {
  it('hides the overlay surface as soon as it is created', () => {
    const s = fakeSurface()
    new OverlayHost(s, () => null)
    expect(s.getVisible()).toBe(false)
  })

  it('open: shows, raises above the page, and takes focus', () => {
    const s = fakeSurface()
    const host = new OverlayHost(s, () => null)
    const seq = host.open('url')
    expect(seq).toBe(1)
    expect(s.getVisible()).toBe(true)
    expect(s.bringToFront).toHaveBeenCalledOnce()
    expect(s.focus).toHaveBeenCalledOnce()
    expect(host.kind).toBe('url')
  })

  it('close: hides completely and returns focus to the page', () => {
    const s = fakeSurface()
    const page = { focus: vi.fn() }
    const host = new OverlayHost(s, () => page)
    host.open('url')
    host.close()
    expect(s.getVisible()).toBe(false)
    expect(host.isOpen).toBe(false)
    expect(page.focus).toHaveBeenCalledOnce()
  })

  it('close when nothing is open is a no-op (does not steal focus)', () => {
    const s = fakeSurface()
    const page = { focus: vi.fn() }
    const host = new OverlayHost(s, () => page)
    host.close()
    expect(page.focus).not.toHaveBeenCalled()
  })

  it('each open gets a new sequence number for matching async acks', () => {
    const host = new OverlayHost(fakeSurface(), () => null)
    expect(host.open('url')).toBe(1)
    host.close()
    expect(host.open('url')).toBe(2)
  })
})
