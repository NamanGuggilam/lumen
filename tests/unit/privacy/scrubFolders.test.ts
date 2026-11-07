import { describe, expect, it } from 'vitest'
import { scrubChanges } from '../../../src/main/privacy/privateSpaces'
import type { ChangeBatch } from '../../../src/main/model'

describe('scrubChanges and folders', () => {
  it('never lets a private Space’s folder reach SQLite', () => {
    const batch = {
      upsert: {
        spaces: [],
        folders: [
          { id: 'f1', spaceId: 'priv', name: 'secret', collapsed: false, order: 0 },
          { id: 'f2', spaceId: 'pub', name: 'ok', collapsed: false, order: 0 },
        ],
        tabs: [],
      },
      delete: { spaces: [], folders: [], tabs: [] },
    } as ChangeBatch
    const out = scrubChanges(batch, new Set(['priv']))
    expect(out.upsert!.folders!.map((f) => f.id)).toEqual(['f2'])
    expect(out.delete!.folders).toEqual(['f1'])
  })
})
