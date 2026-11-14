import { describe, expect, it } from 'vitest'
import { noteKey, notePreview } from '../../src/shared/notes'

describe('noteKey', () => {
  it('one note per page: drops the fragment, trailing slash, www and tracking params; keeps real query params', () => {
    expect(noteKey('https://www.arxiv.org/abs/2401.00001/#sec2')).toBe('https://arxiv.org/abs/2401.00001')
    expect(noteKey('https://youtube.com/watch?v=abc&utm_source=x&si=123')).toBe('https://youtube.com/watch?v=abc')
    expect(noteKey('https://a.com/?b=2&a=1')).toBe(noteKey('https://a.com?a=1&b=2'))
    expect(noteKey('https://a.com/x')).not.toBe(noteKey('https://a.com/y'))
  })
  it('only http(s) pages', () => {
    expect(noteKey('lumen://settings')).toBe(null)
    expect(noteKey('file:///x')).toBe(null)
    expect(noteKey('nope')).toBe(null)
  })
  it('preview is the first non-empty line, shortened', () => {
    expect(notePreview('\n\n  ISCO at r = 6M\nmore')).toBe('ISCO at r = 6M')
    expect(notePreview('x'.repeat(200), 10)).toBe('xxxxxxxxx…')
  })
})

describe('My notes helpers', () => {
  it('title is the first line (or "New note"); the snippet is the next non-empty line', async () => {
    const { myNoteTitle, myNoteSnippet } = await import('../../src/shared/notes')
    expect(myNoteTitle('\n  Groceries \nmilk\n\neggs')).toBe('Groceries')
    expect(myNoteTitle('   \n ')).toBe('New note')
    expect(myNoteSnippet('Groceries\n\n milk \neggs')).toBe('milk')
    expect(myNoteSnippet('just a title')).toBe('')
  })
  it('search patterns escape LIKE wildcards', async () => {
    const { likePattern } = await import('../../src/shared/notes')
    expect(likePattern('50%_off')).toBe('%50\\%\\_off%')
    expect(likePattern('a\\b')).toBe('%a\\\\b%')
  })
})
