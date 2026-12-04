import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db/connection'
import { PermissionManager, type PendingPrompt, type PromptHost, type WatchableContents } from '../../../src/main/privacy/permissionManager'
import { PermissionStore } from '../../../src/main/privacy/permissions'
import { WindowPermissions } from '../../../src/main/privacy/windowPermissions'
import {
  PromptQueue,
  checkAllowed,
  decisionsToStore,
  groupBySite,
  isPersistentPartition,
  kindsFor,
  originOf,
  resolveRequest,
  type Lookup,
  type SitePermission,
} from '../../../src/shared/permissions'

const none: Lookup = () => undefined
const mem = (entries: Record<string, 'allow' | 'deny'>): Lookup => (o, k) => entries[`${o}|${k}`]

describe('pure decisions', () => {
  it('maps electron permissions to prompt kinds', () => {
    expect(kindsFor('media', ['video', 'audio'])).toEqual(['camera', 'microphone'])
    expect(kindsFor('media', ['audio'])).toEqual(['microphone'])
    expect(kindsFor('media', [])).toBeNull()
    expect(kindsFor('geolocation')).toEqual(['geolocation'])
    expect(kindsFor('midi')).toBeNull()
    expect(kindsFor('openExternal')).toBeNull()
  })
  it('only http(s) origins count', () => {
    expect(originOf('https://a.com/x?y')).toBe('https://a.com')
    expect(originOf('http://localhost:3000/p')).toBe('http://localhost:3000')
    expect(originOf('data:text/html,hi')).toBeNull()
    expect(originOf('file:///x')).toBeNull()
    expect(originOf('')).toBeNull()
  })
  it('asks unless remembered; deny wins; exact origin only', () => {
    const o = 'https://a.com'
    expect(resolveRequest(o, ['geolocation'], none)).toBe('ask')
    expect(resolveRequest(o, ['geolocation'], mem({ [`${o}|geolocation`]: 'allow' }))).toBe('allow')
    expect(resolveRequest(o, ['geolocation'], mem({ [`${o}|geolocation`]: 'deny' }))).toBe('deny')
    expect(resolveRequest('https://sub.a.com', ['geolocation'], mem({ [`${o}|geolocation`]: 'allow' }))).toBe('ask')
    expect(resolveRequest('http://a.com', ['geolocation'], mem({ [`${o}|geolocation`]: 'allow' }))).toBe('ask')
    // camera remembered but mic not: still ask; mic blocked: deny the pair
    expect(resolveRequest(o, ['camera', 'microphone'], mem({ [`${o}|camera`]: 'allow' }))).toBe('ask')
    expect(resolveRequest(o, ['camera', 'microphone'], mem({ [`${o}|camera`]: 'allow', [`${o}|microphone`]: 'deny' }))).toBe('deny')
    expect(resolveRequest(null, ['camera'], none)).toBe('deny')
  })
  it('check handler agrees with remembered decisions and never grants otherwise', () => {
    const o = 'https://a.com'
    const l = mem({ [`${o}|notifications`]: 'allow', [`${o}|camera`]: 'allow', [`${o}|microphone`]: 'deny' })
    expect(checkAllowed('fullscreen', null, none)).toBe(true)
    expect(checkAllowed('clipboard-sanitized-write', o, none)).toBe(true)
    expect(checkAllowed('pointerLock', o, none)).toBe(true)
    expect(checkAllowed('notifications', o, l)).toBe(true)
    expect(checkAllowed('notifications', 'https://b.com', l)).toBe(false)
    expect(checkAllowed('media', o, l, 'video')).toBe(true)
    expect(checkAllowed('media', o, l, 'audio')).toBe(false)
    expect(checkAllowed('media', o, l, 'unknown')).toBe(false)
    expect(checkAllowed('geolocation', o, l)).toBe(false)
    expect(checkAllowed('midi', o, l)).toBe(false)
    expect(checkAllowed('notifications', null, l)).toBe(false)
  })
  it('only persistent partitions store; screen sharing is never remembered', () => {
    expect(isPersistentPartition('persist:space-x')).toBe(true)
    expect(isPersistentPartition('private-123')).toBe(false)
    expect(decisionsToStore(['camera', 'microphone'], 'allow', true)).toHaveLength(2)
    expect(decisionsToStore(['camera'], 'allow', false)).toEqual([])
    expect(decisionsToStore(['display-capture'], 'allow', true)).toEqual([])
  })
  it('groups by site', () => {
    const l: SitePermission[] = [
      { origin: 'https://b.com', permission: 'notifications', decision: 'deny', updatedAt: 1 },
      { origin: 'https://a.com', permission: 'microphone', decision: 'allow', updatedAt: 1 },
      { origin: 'https://a.com', permission: 'camera', decision: 'allow', updatedAt: 1 },
    ]
    const g = groupBySite(l)
    expect(g.map((x) => x.origin)).toEqual(['https://a.com', 'https://b.com'])
    expect(g[0]!.items.map((i) => i.permission)).toEqual(['camera', 'microphone'])
  })
  it('queues per tab', () => {
    const q = new PromptQueue<{ id: string; group: number }>()
    q.add({ id: 'a', group: 1 })
    q.add({ id: 'b', group: 2 })
    q.add({ id: 'c', group: 1 })
    expect(q.head(1)?.id).toBe('a')
    expect(q.head(2)?.id).toBe('b')
    expect(q.head(null)).toBeUndefined()
    expect(q.pending(1)).toBe(2)
    expect(q.drop(1).map((x) => x.id)).toEqual(['a', 'c'])
    expect(q.head(1)).toBeUndefined()
    expect(q.head(2)?.id).toBe('b')
  })
})

describe('store', () => {
  it('upserts, lists, removes, clears', () => {
    const db = openDatabase(':memory:')
    const s = new PermissionStore(db.raw)
    s.set('https://a.com', 'camera', 'allow', 5)
    s.set('https://a.com', 'camera', 'deny', 6)
    s.set('https://b.com', 'geolocation', 'allow', 7)
    expect(s.get('https://a.com', 'camera')).toBe('deny')
    expect(s.list()).toHaveLength(2)
    s.remove('https://a.com', 'camera')
    expect(s.get('https://a.com', 'camera')).toBeUndefined()
    s.clear()
    expect(s.list()).toEqual([])
    db.close()
  })
})

// ── manager with fake window/page ──────────────────────────────────────────

function setup(partition = 'persist:space-1', url = 'https://a.com/page') {
  const db = openDatabase(':memory:')
  const store = new PermissionStore(db.raw)
  let active: number | null = 1
  let changes = 0
  const win = new WindowPermissions({ activeWcIds: () => (active === null ? [] : [active]), ownsContents: (id) => id === 1 || id === 2, onChange: () => changes++ })
  const handlers: Record<string, () => void> = {}
  const mkwc = (id: number): WatchableContents => ({
    id,
    getURL: () => url,
    on: (_e, cb) => void (handlers[`nav${id}`] = () => cb({ isMainFrame: true, isSameDocument: false })),
    once: (_e, cb) => void (handlers[`destroy${id}`] = cb),
  })
  const mgr = new PermissionManager(store, () => win as PromptHost)
  return { mgr, store, win, mkwc, handlers, setActive: (n: number | null) => (active = n), changes: () => changes, partition }
}

describe('WindowPermissions with a right-panel page', () => {
  const mk = (ids: () => number[]) => new WindowPermissions({ activeWcIds: ids, ownsContents: () => true, onChange: () => {} })
  const prompt = (id: string, group: number) => ({ id, group, origin: `https://${id}.com`, kinds: ['microphone' as const], sources: undefined, canRemember: true, settle: () => {} })
  it('shows the panel page prompt only while the panel is on screen, after the tab', () => {
    let ids = [1]
    const win = mk(() => ids)
    win.enqueue(prompt('panel', 7))
    expect(win.current()).toBeNull() // panel hidden: nothing to show
    ids = [1, 7]
    expect(win.current()?.origin).toBe('https://panel.com')
    expect(win.currentGroup()).toBe(7)
    win.enqueue(prompt('tab', 1))
    expect(win.current()?.origin).toBe('https://tab.com') // the tab's prompt first
    win.respond('tab', { decision: 'deny', remember: false })
    expect(win.currentGroup()).toBe(7)
  })
})

describe('PermissionManager', () => {
  it('denies when nobody answers; grants only on explicit Allow', () => {
    const t = setup()
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/page' }, (g) => got.push(g))
    expect(got).toEqual([]) // pending, not granted
    const cur = t.win.current()!
    expect(cur.origin).toBe('https://a.com')
    t.win.respond(cur.requestId, { decision: 'allow', remember: false })
    expect(got).toEqual([true])
    expect(t.store.list()).toEqual([])
    // asked again next time (not remembered)
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    expect(got).toEqual([true])
  })
  it('Esc / dismiss = Block for this time, nothing stored', () => {
    const t = setup()
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'notifications', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    t.win.dismissCurrent()
    expect(got).toEqual([false])
    expect(t.store.list()).toEqual([])
  })
  it('a card the user opened from a menu saves Allow or Block; Esc saves nothing; private sessions are never asked', () => {
    const t = setup()
    expect(t.mgr.askSite(t.partition, t.mkwc(1), ['camera', 'microphone'])).toBe(true)
    expect(t.win.current()).toMatchObject({ origin: 'https://a.com', kinds: ['camera', 'microphone'], manual: true })
    t.win.dismissCurrent()
    expect(t.store.list()).toEqual([])
    t.mgr.askSite(t.partition, t.mkwc(1), ['camera', 'microphone'])
    t.win.respond(t.win.current()!.requestId, { decision: 'allow', remember: true })
    expect(t.store.get('https://a.com', 'camera')).toBe('allow')
    expect(t.store.get('https://a.com', 'microphone')).toBe('allow')
    // The site's own request is now granted without a prompt.
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'media', requestingUrl: 'https://a.com/', mediaTypes: ['audio'] }, (g) => got.push(g))
    expect(got).toEqual([true])
    expect(setup('private-1').mgr.askSite('private-1', t.mkwc(1), ['camera'])).toBe(false)
  })
  it('remembered Allow is reused without a prompt; remembered Block denies silently', () => {
    const t = setup()
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'media', mediaTypes: ['video', 'audio'], requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    t.win.respond(t.win.current()!.requestId, { decision: 'allow', remember: true })
    expect(t.store.list().map((p) => p.permission).sort()).toEqual(['camera', 'microphone'])
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'media', mediaTypes: ['video', 'audio'], requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    expect(got).toEqual([true, true])
    expect(t.win.current()).toBeNull()
    expect(t.mgr.check(t.partition, 'media', 'https://a.com', 'video')).toBe(true)
    expect(t.mgr.check(t.partition, 'media', 'https://evil.com', 'video')).toBe(false)
    t.store.set('https://a.com', 'geolocation', 'deny')
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    expect(got.at(-1)).toBe(false)
    expect(t.win.current()).toBeNull()
  })
  it('Private partitions never store and ignore stored decisions', () => {
    const t = setup('private-abc')
    t.store.set('https://a.com', 'geolocation', 'allow')
    const got: boolean[] = []
    t.mgr.request({ partition: 'private-abc', wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    const cur = t.win.current()!
    expect(cur.canRemember).toBe(false)
    t.win.respond(cur.requestId, { decision: 'allow', remember: true })
    expect(got).toEqual([true])
    expect(t.store.list()).toHaveLength(1) // only the one we seeded
    expect(t.mgr.check('private-abc', 'geolocation', 'https://a.com')).toBe(false)
  })
  it('queues per tab: a background tab prompt does not show until it is active', () => {
    const t = setup()
    const got: string[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(2), permission: 'notifications', requestingUrl: 'https://a.com/' }, (g) => got.push(`2:${g}`))
    expect(t.win.current()).toBeNull() // tab 1 active, nothing for it
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(`1:${g}`))
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'clipboard-read', requestingUrl: 'https://a.com/' }, (g) => got.push(`1b:${g}`))
    expect(t.win.current()!.kinds).toEqual(['geolocation'])
    expect(t.win.current()!.waiting).toBe(1)
    t.setActive(2)
    expect(t.win.current()!.kinds).toEqual(['notifications'])
  })
  it('navigation or close denies pending prompts', () => {
    const t = setup()
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    t.handlers['nav1']!()
    expect(got).toEqual([false])
    expect(t.win.current()).toBeNull()
    const t2 = setup()
    const got2: boolean[] = []
    t2.mgr.request({ partition: t2.partition, wc: t2.mkwc(1), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got2.push(g))
    t2.handlers['destroy1']!()
    expect(got2).toEqual([false])
  })
  it('denies non-tab contents, opaque origins and unpromptable permissions', () => {
    const t = setup()
    const got: boolean[] = []
    t.mgr.request({ partition: t.partition, wc: t.mkwc(99), permission: 'geolocation', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    t.mgr.request({ partition: t.partition, wc: t.mkwc(1), permission: 'midi', requestingUrl: 'https://a.com/' }, (g) => got.push(g))
    const d = setup('persist:x', 'data:text/html,hi')
    d.mgr.request({ partition: 'persist:x', wc: d.mkwc(1), permission: 'geolocation', requestingUrl: 'data:text/html,hi' }, (g) => got.push(g))
    expect(got).toEqual([false, false, false])
  })
  it('screen sharing returns only the source the user picked, never remembered', async () => {
    const t = setup()
    const chosen: unknown[] = []
    const native = { id: 'screen:1:0' }
    const p = t.mgr.displayMedia(
      {
        partition: t.partition,
        wc: t.mkwc(1),
        securityOrigin: 'https://a.com',
        sources: async () => [
          { id: 'screen:1:0', name: 'Screen 1', kind: 'screen', thumbnail: '', native },
          { id: 'window:2:0', name: 'Win', kind: 'window', thumbnail: '', native: { id: 'w' } },
        ],
      },
      (s) => chosen.push(s),
    )
    await p
    const cur = t.win.current()!
    expect(cur.canRemember).toBe(false)
    expect(cur.sources?.map((s) => s.id)).toEqual(['screen:1:0', 'window:2:0'])
    t.win.respond(cur.requestId, { decision: 'allow', remember: true, sourceId: 'screen:1:0' })
    expect(chosen).toEqual([native])
    expect(t.store.list()).toEqual([])
    // Block → null
    const p2 = t.mgr.displayMedia({ partition: t.partition, wc: t.mkwc(1), securityOrigin: 'https://a.com', sources: async () => [{ id: 's', name: 's', kind: 'screen', thumbnail: '', native }] }, (s) => chosen.push(s))
    await p2
    t.win.dismissCurrent()
    expect(chosen.at(-1)).toBeNull()
  })
})
