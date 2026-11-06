import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../../src/main/db/connection'
import { archiveTabs, BrowserModel } from '../../../src/main/model'
import { DEFAULT_SETTINGS } from '../../../src/shared/settings'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lumen-snooze-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const boot = (path: string) => {
  const db = openDatabase(path)
  let n = Date.now()
  const model = new BrowserModel(
    { spaces: db.spaces.all(), tabs: db.tabs.all() },
    { now: () => Date.now(), newId: () => `n${n++}`, settings: () => DEFAULT_SETTINGS },
  )
  return { db, model }
}

describe('across a restart', () => {
  it('archived parentId survives the DB; restore lands as last child; snooze persists', () => {
    const path = join(dir, 'l.db')
    let { db, model } = boot(path)
    model.seedIfEmpty()
    const p = model.createTab({ url: 'https://p.com', activate: false })
    const k1 = model.createTab({ url: 'https://k1.com', parentId: p.id, activate: false })
    const k2 = model.createTab({ url: 'https://k2.com', parentId: p.id, activate: false })
    const s = model.createTab({ url: 'https://s.com', activate: false })
    db.tabs.applyChanges(model.drainChanges())
    db.archived.add(archiveTabs(model, [k1.id], 'manual'))
    model.snoozeTab(s.id, 9_999_999_999_999)
    db.tabs.applyChanges(model.drainChanges())
    db.close()
    ;({ db, model } = boot(path))
    expect(model.getTab(s.id)?.snoozedUntil).toBe(9_999_999_999_999)
    expect(model.snoozedTabs.map((t) => t.id)).toEqual([s.id])
    const rec = db.archived.list().find((a) => a.id === k1.id)!
    expect(rec.parentId).toBe(p.id)
    model.restoreArchived(rec)
    expect(model.childrenOf(p.id)).toEqual([k2.id, k1.id])
    // parent gone before restore -> top of the list
    model.removeTabs([k1.id])
    model.removeTabs([p.id])
    expect(model.restoreArchived(rec).parentId).toBeNull()
    db.close()
  })
})
