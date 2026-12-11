import { describe, expect, it } from 'vitest'
import { addScene, makeScene, sanitizeScenes, sceneNameFromQuery } from '../../src/shared/scenes'

describe('scenes', () => {
  it('reads the name from "scene <name>" typed in the command bar', () => {
    expect(sceneNameFromQuery('scene Physics')).toBe('Physics')
    expect(sceneNameFromQuery('  Scene  college apps ')).toBe('college apps')
    expect(sceneNameFromQuery('scene')).toBeNull()
    expect(sceneNameFromQuery('scenery')).toBeNull()
    expect(sceneNameFromQuery('my scene x')).toBeNull()
  })
  it('keeps web pages only, and the active tab and split panes follow what was kept', () => {
    const s = makeScene({
      id: 's1',
      name: ' Physics ',
      now: 5,
      tabs: [
        { id: 'a', url: 'lumen://settings', title: 'Settings' },
        { id: 'b', url: 'https://arxiv.org/abs/1', title: 'Paper', scrollY: 420.4 },
        { id: 'c', url: 'https://example.com/', title: '' },
      ],
      activeId: 'c',
      splitIds: ['b', 'c'],
      panelId: 'p',
    })
    expect(s).toEqual({ id: 's1', name: 'Physics', createdAt: 5, tabs: [{ url: 'https://arxiv.org/abs/1', title: 'Paper', scrollY: 420 }, { url: 'https://example.com/', title: 'https://example.com/' }], active: 1, split: [0, 1], panelId: 'p' })
    // A split pane that was not kept: no split. Nothing to keep: no scene.
    expect(makeScene({ id: 's', name: 'x', now: 1, tabs: [{ id: 'a', url: 'lumen://x', title: '' }, { id: 'b', url: 'https://b.example/', title: 'B' }], splitIds: ['a', 'b'] })?.split).toBeUndefined()
    expect(makeScene({ id: 's', name: 'x', now: 1, tabs: [{ id: 'a', url: 'lumen://x', title: '' }] })).toBeNull()
  })
  it('a scene saved under an existing name replaces it; stored junk is dropped', () => {
    const one = makeScene({ id: '1', name: 'Physics', now: 1, tabs: [{ id: 'a', url: 'https://a.example/', title: 'A' }] })!
    const two = makeScene({ id: '2', name: 'physics', now: 2, tabs: [{ id: 'b', url: 'https://b.example/', title: 'B' }] })!
    const other = makeScene({ id: '3', name: 'Apps', now: 3, tabs: [{ id: 'c', url: 'https://c.example/', title: 'C' }] })!
    expect(addScene(addScene([one], other), two).map((s) => s.id)).toEqual(['2', '3'])
    expect(sanitizeScenes([one, { id: 'x' }, null, { id: 'y', name: 'bad', tabs: [{ url: 'javascript:alert(1)' }] }, { ...other, split: [0, 9] }])).toEqual([one, { ...other }])
    expect(sanitizeScenes('nope')).toEqual([])
  })
})
