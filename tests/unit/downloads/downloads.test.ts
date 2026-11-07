import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { DownloadManager, type ItemLike } from '../../../src/main/downloads/manager'
import { DownloadsRepo, type DownloadStore } from '../../../src/main/downloads/repo'
import { openDatabase } from '../../../src/main/db/connection'
import {
  clearFinished,
  formatBytes,
  hostOf,
  isPersistentPartition,
  isRiskyFile,
  removeEntry,
  settleStale,
  sizeLabel,
  summarize,
  upsertEntry,
  type DownloadEntry,
} from '../../../src/shared/downloads'

const entry = (id: string, extra: Partial<DownloadEntry> = {}): DownloadEntry => ({
  id,
  url: 'https://e.com/a.zip',
  filename: 'a.zip',
  path: '/d/a.zip',
  state: 'completed',
  receivedBytes: 10,
  totalBytes: 10,
  startedAt: 1,
  partition: 'persist:space-1',
  ...extra,
})

describe('isRiskyFile', () => {
  it.each(['a.dmg', 'A.PKG', 'x.app', 'setup.exe', 'x.msi', 'run.bat', 'x.cmd', 'i.sh', 'x.command', 'x.jar', 'x.scpt', 'disc.iso', '/tmp/a/b.DMG'])('%s is risky', (n) => {
    expect(isRiskyFile(n)).toBe(true)
  })
  it.each(['a.pdf', 'photo.png', 'notes.txt', 'archive.zip', 'noext', '.dmg', 'dmg', 'a.dmg.txt', 'shell'])('%s is not', (n) => {
    expect(isRiskyFile(n)).toBe(false)
  })
})

describe('private-vs-persist rule', () => {
  it('only persist: partitions are persistent', () => {
    expect(isPersistentPartition('persist:space-abc')).toBe(true)
    expect(isPersistentPartition('persist:space-inbox')).toBe(true)
    expect(isPersistentPartition('space-private-abc')).toBe(false)
    expect(isPersistentPartition('')).toBe(false)
  })
})

describe('list reducers', () => {
  it('upsert adds newest first and replaces by id', () => {
    let l: DownloadEntry[] = []
    l = upsertEntry(l, entry('a'))
    l = upsertEntry(l, entry('b'))
    expect(l.map((x) => x.id)).toEqual(['b', 'a'])
    l = upsertEntry(l, entry('a', { receivedBytes: 99 }))
    expect(l.map((x) => x.id)).toEqual(['b', 'a'])
    expect(l[1]!.receivedBytes).toBe(99)
  })
  it('remove and clear keep only active items', () => {
    const l = [entry('a'), entry('b', { state: 'progressing' }), entry('c', { state: 'cancelled' })]
    expect(removeEntry(l, 'a').map((x) => x.id)).toEqual(['b', 'c'])
    expect(clearFinished(l).map((x) => x.id)).toEqual(['b'])
  })
  it('settleStale turns progressing into interrupted', () => {
    expect(settleStale(entry('a', { state: 'progressing' })).state).toBe('interrupted')
    expect(settleStale(entry('a')).state).toBe('completed')
  })
  it('summarize: idle, determinate, indeterminate', () => {
    expect(summarize([entry('a')])).toEqual({ active: 0, fraction: null })
    expect(summarize([entry('a', { state: 'progressing', receivedBytes: 25, totalBytes: 100 }), entry('b', { state: 'progressing', receivedBytes: 75, totalBytes: 100 })])).toEqual({ active: 2, fraction: 0.5 })
    expect(summarize([entry('a', { state: 'progressing', receivedBytes: 5, totalBytes: 0 })])).toEqual({ active: 1, fraction: null })
  })
  it('labels', () => {
    expect(hostOf('https://files.example.com:8080/x')).toBe('files.example.com:8080')
    expect(hostOf('not a url')).toBe('not a url')
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1_500_000)).toBe('1.5 MB')
    expect(sizeLabel(entry('a', { state: 'progressing', receivedBytes: 1_000_000, totalBytes: 4_000_000 }))).toBe('1.0 MB of 4.0 MB')
    expect(sizeLabel(entry('a'))).toBe('10 B')
  })
})

class FakeItem extends EventEmitter implements ItemLike {
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' = 'progressing'
  received = 0
  resumable = false
  resumed = 0
  constructor(
    private url = 'https://e.com/f.bin',
    private name = 'f.bin',
    private total = 100,
    private path = '/d/f.bin',
  ) {
    super()
  }
  getURL = () => this.url
  getFilename = () => this.name
  getSavePath = () => this.path
  getReceivedBytes = () => this.received
  getTotalBytes = () => this.total
  getStartTime = () => 1000
  getState = () => this.state
  canResume = () => this.resumable
  resume = () => {
    this.resumed++
    this.state = 'progressing'
    this.emit('updated', {}, 'progressing')
  }
  cancel = () => {
    this.state = 'cancelled'
    this.emit('done', {}, 'cancelled')
  }
  progress(n: number) {
    this.received = n
    this.emit('updated', {}, 'progressing')
  }
  finish() {
    this.state = 'completed'
    this.received = this.total
    this.emit('done', {}, 'completed')
  }
}

function setup(store: DownloadStore | null = null) {
  const pushes: number[] = []
  const timers: (() => void)[] = []
  const redownloads: [string, string][] = []
  const m = new DownloadManager({
    store,
    redownload: (u, p) => redownloads.push([u, p]),
    onChange: (p) => pushes.push(p.items.length),
    throttleMs: 250,
    setTimer: (fn) => {
      timers.push(fn)
      return timers.length
    },
    clearTimer: () => {},
  })
  return { m, pushes, timers, redownloads }
}

describe('DownloadManager', () => {
  it('tracks an item through progress to completion; progress pushes are throttled', () => {
    const { m, pushes, timers } = setup()
    const it = new FakeItem()
    const id = m.track(it, 'persist:space-1')
    expect(m.get(id)!.state).toBe('progressing')
    const after = pushes.length
    it.progress(10)
    it.progress(20)
    it.progress(30)
    expect(pushes.length).toBe(after) // nothing pushed yet
    expect(timers.length).toBe(1) // one trailing timer for three updates
    expect(m.get(id)!.receivedBytes).toBe(30)
    timers[0]!()
    expect(pushes.length).toBe(after + 1)
    it.finish()
    expect(m.get(id)).toMatchObject({ state: 'completed', receivedBytes: 100 })
    expect(pushes.length).toBe(after + 2) // state changes push immediately
  })

  it('persists persistent partitions and keeps private ones in memory only', () => {
    const db = openDatabase(':memory:')
    const store = new DownloadsRepo(db.raw)
    const { m } = setup(store)
    const a = new FakeItem('https://e.com/a', 'a.bin')
    const b = new FakeItem('https://e.com/b', 'b.bin')
    m.track(a, 'persist:space-1')
    m.track(b, 'space-private-x')
    a.finish()
    b.finish()
    const rows = store.all()
    expect(rows.map((r) => r.partition)).toEqual(['persist:space-1'])
    expect(rows[0]!.state).toBe('completed')
    expect(m.list()).toHaveLength(2)
    db.close()
  })

  it('reloads from the store; a download left progressing becomes interrupted', () => {
    const db = openDatabase(':memory:')
    const store = new DownloadsRepo(db.raw)
    store.upsert(entry('x', { state: 'progressing' }))
    store.upsert(entry('y'))
    const m2 = new DownloadManager({ store, redownload: () => {}, onChange: () => {}, throttleMs: 1 })
    expect(m2.get('x')!.state).toBe('interrupted')
    expect(store.all().find((e) => e.id === 'x')!.state).toBe('interrupted')
    db.close()
  })

  it('private downloads vanish when their partition has no tab left; active ones are cancelled', () => {
    const { m } = setup()
    const priv = new FakeItem()
    const persist = new FakeItem()
    const pid = m.track(priv, 'space-private-a')
    const sid = m.track(persist, 'persist:space-1')
    m.pruneVolatile(new Set(['space-private-a']))
    expect(m.get(pid)).toBeDefined()
    m.pruneVolatile(new Set())
    expect(m.get(pid)).toBeUndefined()
    expect(priv.state).toBe('cancelled')
    expect(m.get(sid)).toBeDefined()
  })

  it('cancel then retry re-downloads the URL in the same partition and drops the old row', () => {
    const { m, redownloads } = setup()
    const it = new FakeItem('https://e.com/big.iso', 'big.iso')
    const id = m.track(it, 'persist:space-9')
    m.cancel(id)
    expect(m.get(id)!.state).toBe('cancelled')
    expect(m.retry(id)).toBe(true)
    expect(redownloads).toEqual([['https://e.com/big.iso', 'persist:space-9']])
    expect(m.get(id)).toBeUndefined()
  })

  it('retry resumes an interrupted item in place when it can', () => {
    const { m, redownloads } = setup()
    const it = new FakeItem()
    const id = m.track(it, 'persist:space-1')
    it.state = 'interrupted'
    it.resumable = true
    it.emit('updated', {}, 'interrupted')
    expect(m.get(id)).toMatchObject({ state: 'interrupted', canResume: true })
    expect(m.retry(id)).toBe(true)
    expect(it.resumed).toBe(1)
    expect(redownloads).toHaveLength(0)
    expect(m.get(id)!.state).toBe('progressing')
  })

  it('retry refuses active items; remove and clear drop rows', () => {
    const { m } = setup()
    const a = new FakeItem()
    const b = new FakeItem()
    const ia = m.track(a, 'persist:space-1')
    const ib = m.track(b, 'persist:space-1')
    expect(m.retry(ia)).toBe(false)
    b.finish()
    m.clear()
    expect(m.get(ib)).toBeUndefined()
    expect(m.get(ia)).toBeDefined()
    m.remove(ia)
    expect(m.list()).toHaveLength(0)
  })
})
