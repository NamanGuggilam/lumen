import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db'
import { memoryCipher } from '../../src/main/passwords/cipher'
import { AutofillController, type AutofillCard } from '../../src/main/passwords/autofillController'
import { PasswordStore } from '../../src/main/passwords/store'

function setup(over: { private?: boolean; url?: string } = {}) {
  const store = new PasswordStore(openDatabase(':memory:').raw, memoryCipher())
  const shown: AutofillCard[] = []
  const fills: { tabId: string; username: string; password: string }[] = []
  const toasts: string[] = []
  const timers: (() => void)[] = []
  let hidden = 0
  const env = { url: over.url ?? 'https://github.com/login', settings: { autofill: true, offerToSave: true }, active: 't1' as string | null }
  const c = new AutofillController({
    store,
    settings: () => env.settings,
    activeTabId: () => env.active,
    isPrivateTab: () => !!over.private,
    tabUrl: () => env.url,
    tabGeometry: () => ({ bounds: { x: 100, y: 50, width: 1000, height: 700 }, zoom: 1 }),
    contentRect: () => ({ x: 100, y: 50, width: 1000, height: 700 }),
    show: (card) => (shown.push(card), true),
    hide: () => void hidden++,
    fill: (tabId, m) => fills.push({ tabId, ...m }),
    toast: (t) => toasts.push(t),
    now: () => 0,
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {},
  })
  return { store, c, shown, fills, toasts, timers, env, hiddenCount: () => hidden }
}
const focus = { kind: 'focus' as const, field: 'password' as const, rect: { x: 10, y: 10, width: 200, height: 30 } }

describe('AutofillController', () => {
  it('offers the site\'s accounts (usernames only) and fills the picked one', () => {
    const t = setup()
    t.store.save({ origin: 'https://github.com', username: 'me', password: 'pw' })
    t.c.field('t1', focus)
    expect(t.shown).toEqual([{ mode: 'fill', site: 'github.com', accounts: [{ id: expect.any(String), username: 'me' }] }])
    t.c.pick((t.shown[0] as { accounts: { id: string }[] }).accounts[0]!.id)
    expect(t.fills).toEqual([{ tabId: 't1', username: 'me', password: 'pw' }])
  })
  it('never fills after the page moved to another origin, or for an id that was not offered', () => {
    const t = setup()
    t.store.save({ origin: 'https://github.com', username: 'me', password: 'pw' })
    const other = t.store.save({ origin: 'https://other.com', username: 'o', password: 'x' })
    expect(other).toBe('added')
    t.c.field('t1', focus)
    t.c.pick(t.store.forOrigin('https://other.com')[0]!.id)
    expect(t.fills).toEqual([])
    t.c.field('t1', focus)
    t.env.url = 'https://evil.com/'
    t.c.pick(t.store.forOrigin('https://github.com')[0]!.id)
    expect(t.fills).toEqual([])
  })
  it('nothing for background tabs, no saved logins, or with autofill off', () => {
    const t = setup()
    t.c.field('t1', focus)
    expect(t.shown).toEqual([])
    t.store.save({ origin: 'https://github.com', username: 'me', password: 'pw' })
    t.c.field('t2', focus)
    t.env.settings.autofill = false
    t.c.field('t1', focus)
    expect(t.shown).toEqual([])
  })
  it('typing closes the picker; blur closes it after a moment', () => {
    const t = setup()
    t.store.save({ origin: 'https://github.com', username: 'me', password: 'pw' })
    t.c.field('t1', focus)
    t.c.field('t1', { kind: 'input' })
    expect(t.c.showing).toBe(null)
    t.c.field('t1', focus)
    t.c.field('t1', { kind: 'blur' })
    expect(t.c.showing).toBe('fill')
    t.timers.at(-1)!()
    expect(t.c.showing).toBe(null)
  })
  it('offers to save a new login, update a changed one, and stays quiet for the same one', () => {
    const t = setup()
    t.c.submitted('t1', { username: 'me', password: 'pw' })
    expect(t.shown.at(-1)).toEqual({ mode: 'save', site: 'github.com', username: 'me', update: false })
    t.c.answer('save')
    expect(t.toasts).toEqual(['Password saved'])
    t.c.submitted('t1', { username: 'me', password: 'pw' })
    expect(t.c.showing).toBe(null)
    t.c.submitted('t1', { username: 'me', password: 'pw2' })
    expect(t.shown.at(-1)).toMatchObject({ mode: 'save', update: true })
    t.c.answer('save')
    expect(t.store.password(t.store.forOrigin('https://github.com')[0]!.id)).toBe('pw2')
  })
  it('Never remembers the site; Incognito and non-http pages are never offered', () => {
    const t = setup()
    t.c.submitted('t1', { username: 'me', password: 'pw' })
    t.c.answer('never')
    t.c.submitted('t1', { username: 'me', password: 'pw' })
    expect(t.c.showing).toBe(null)
    expect(t.store.list()).toEqual([])
    const p = setup({ private: true })
    p.c.submitted('t1', { username: 'me', password: 'pw' })
    expect(p.shown).toEqual([])
    const f = setup({ url: 'file:///login.html' })
    f.c.submitted('t1', { username: 'me', password: 'pw' })
    expect(f.shown).toEqual([])
  })
})
