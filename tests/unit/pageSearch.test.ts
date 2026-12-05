import { describe, expect, it } from 'vitest'
import { contentSnippet, isRawPageMatch, pageSearchScript } from '../../src/shared/pageSearch'

/** Run the page script against a stand-in document. */
function runIn(text: string | null, query: string): unknown {
  const document = { body: text === null ? null : { innerText: text } }
  return new Function('document', `return ${pageSearchScript(query)}`)(document)
}

describe('pageSearchScript', () => {
  it('finds the first match, ignoring case, and returns only the text around it', () => {
    const text = 'x'.repeat(500) + ' The Kerr-Newman metric describes a charged, rotating black hole. ' + 'y'.repeat(500)
    const r = runIn(text, '  kerr-newman ') as { before: string; match: string; after: string }
    expect(r.match).toBe('Kerr-Newman')
    expect(r.before.length).toBe(40)
    expect(r.after.length).toBe(90)
    expect(isRawPageMatch(r)).toBe(true)
  })
  it('is null without a match, without a body, and for an empty query', () => {
    expect(runIn('hello world', 'kerr')).toBeNull()
    expect(runIn(null, 'kerr')).toBeNull()
    expect(runIn('hello', '   ')).toBeNull()
  })
  it('a query cannot break out of the script', () => {
    expect(runIn('say "hi"); alert(1); (" there', '"); alert(1); ("')).toMatchObject({ match: '"); alert(1); ("' })
  })
})

describe('contentSnippet', () => {
  it('collapses whitespace and reports where the match sits', () => {
    const s = contentSnippet({ before: 'The\n\n  charged ', match: 'black\thole', after: ' spins.\n' })
    expect(s.snippet).toBe('The charged black hole spins.')
    expect(s.snippet.slice(...s.match)).toBe('black hole')
  })
  it('cut text gets an ellipsis at a word boundary', () => {
    const s = contentSnippet({ before: 'x'.repeat(10) + ' ' + 'word '.repeat(6).slice(0, 29), match: 'ISCO', after: ' radius ' + 'a'.repeat(82) })
    expect(s.snippet.startsWith('…word')).toBe(true)
    expect(s.snippet.endsWith(' radius…')).toBe(true)
    expect(s.snippet.slice(...s.match)).toBe('ISCO')
  })
  it('rejects anything that is not a match object', () => {
    expect(isRawPageMatch(null)).toBe(false)
    expect(isRawPageMatch({ before: '', match: '', after: '' })).toBe(false)
    expect(isRawPageMatch('text')).toBe(false)
  })
})
