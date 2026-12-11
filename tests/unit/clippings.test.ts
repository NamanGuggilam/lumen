import { describe, expect, it } from 'vitest'
import { applyClipRead, clipIsStale, clipPickerScript, clipReadScript, clipText, sameClipPage, sanitizeClippings, type Clipping } from '../../src/shared/clippings'

const clip: Clipping = { id: 'c', url: 'https://grades.example/course?id=7', title: 'Grades', spaceId: 's', selector: '#total', text: '91%', updatedAt: 100 }

describe('live clippings', () => {
  it('keeps one short line of text', () => {
    expect(clipText('  91 %\n  of  100 ')).toBe('91 % of 100')
    expect(clipText('x'.repeat(200))).toHaveLength(80)
    expect(clipText(null)).toBe('')
  })
  it('a read updates the text; a read that finds nothing keeps the old text and marks it missing', () => {
    expect(applyClipRead(clip, '91%', 500)).toBe(clip) // nothing changed: same object, nothing to save
    expect(applyClipRead(clip, ' 93% ', 500)).toEqual({ ...clip, text: '93%', updatedAt: 500 })
    const gone = applyClipRead(clip, null, 500)
    expect(gone).toEqual({ ...clip, missing: true })
    expect(applyClipRead(gone, '', 600)).toBe(gone)
    expect(applyClipRead(gone, '91%', 700)).toEqual({ ...clip, updatedAt: 700 })
  })
  it('is stale after the refresh time, and a failed load is not retried before it passes again', () => {
    const MIN = 60_000
    expect(clipIsStale(clip, 100 + 14 * MIN, 15)).toBe(false)
    expect(clipIsStale(clip, 100 + 15 * MIN, 15)).toBe(true)
    expect(clipIsStale(clip, 100 + 20 * MIN, 15, 100 + 15 * MIN)).toBe(false)
  })
  it('the same page ignores the fragment but not the query', () => {
    expect(sameClipPage('https://a.example/x?id=7#top', 'https://a.example/x?id=7')).toBe(true)
    expect(sameClipPage('https://a.example/x?id=8', 'https://a.example/x?id=7')).toBe(false)
    expect(sameClipPage('nope', 'https://a.example/')).toBe(false)
  })
  it('drops stored junk, and the page scripts are self-contained and send nothing', () => {
    expect(sanitizeClippings([clip, { ...clip, id: 'x', url: 'file:///etc/passwd' }, { ...clip, id: 'y', selector: '' }, null])).toEqual([clip])
    for (const code of [clipPickerScript(), clipReadScript('#a > b:nth-of-type(2)')]) {
      expect(() => new Function(`return ${code}`)).not.toThrow()
      expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|postMessage/)
    }
  })
})
