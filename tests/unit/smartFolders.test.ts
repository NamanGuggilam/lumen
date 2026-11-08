import { describe, expect, it } from 'vitest'
import { matchSmartFolder, normalizeRule, parseRules, ruleMatches } from '../../src/shared/smartFolders'

describe('smart folder rules', () => {
  it('normalizes sites, paths and wildcards; rejects junk', () => {
    expect(normalizeRule(' https://www.ArXiv.org/ ')).toBe('arxiv.org')
    expect(normalizeRule('github.com/NamanGuggilam/')).toBe('github.com/namanguggilam')
    expect(normalizeRule('*.edu')).toBe('*.edu')
    expect(normalizeRule('localhost:3000')).toBe('localhost:3000')
    for (const bad of ['', 'not a site', 'arxiv', 'ht!tp', 'a b.com']) expect(normalizeRule(bad)).toBe(null)
  })
  it('parses a list: commas or lines, unique', () => {
    expect(parseRules('arxiv.org, nature.com\narxiv.org\n\njunk')).toEqual(['arxiv.org', 'nature.com'])
  })
  it('matches a site and its subdomains, a path prefix, a wildcard; never lookalikes', () => {
    expect(ruleMatches('arxiv.org', 'https://export.arxiv.org/abs/1')).toBe(true)
    expect(ruleMatches('arxiv.org', 'https://www.arxiv.org/')).toBe(true)
    expect(ruleMatches('arxiv.org', 'https://notarxiv.org/')).toBe(false)
    expect(ruleMatches('arxiv.org', 'https://arxiv.org.evil.com/')).toBe(false)
    expect(ruleMatches('github.com/namanguggilam', 'https://github.com/NamanGuggilam/lumen')).toBe(true)
    expect(ruleMatches('github.com/namanguggilam', 'https://github.com/NamanGuggilamX')).toBe(false)
    expect(ruleMatches('*.edu', 'https://blackboard.unt.edu/x')).toBe(true)
    expect(ruleMatches('arxiv.org', 'file:///arxiv.org')).toBe(false)
  })
  it('first matching folder in this Space, by order', () => {
    const folders = [
      { id: 'b', spaceId: 's', order: 2, rules: ['arxiv.org'] },
      { id: 'a', spaceId: 's', order: 1, rules: ['export.arxiv.org'] },
      { id: 'x', spaceId: 'other', order: 0, rules: ['arxiv.org'] },
      { id: 'plain', spaceId: 's', order: 0 },
    ]
    expect(matchSmartFolder('https://export.arxiv.org/abs/1', folders, 's')).toBe('a')
    expect(matchSmartFolder('https://arxiv.org/abs/1', folders, 's')).toBe('b')
    expect(matchSmartFolder('https://example.com', folders, 's')).toBe(null)
  })
})
