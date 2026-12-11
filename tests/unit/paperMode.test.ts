import { describe, expect, it } from 'vitest'
import { arxivHtmlUrl, paperModeScript } from '../../src/shared/paperMode'

describe('paper mode', () => {
  it("finds arXiv's web version from an abstract or PDF address", () => {
    expect(arxivHtmlUrl('https://arxiv.org/abs/2401.12345')).toBe('https://arxiv.org/html/2401.12345')
    expect(arxivHtmlUrl('https://arxiv.org/pdf/2401.12345v2')).toBe('https://arxiv.org/html/2401.12345v2')
    expect(arxivHtmlUrl('https://www.arxiv.org/pdf/2401.12345.pdf')).toBe('https://arxiv.org/html/2401.12345')
    expect(arxivHtmlUrl('https://arxiv.org/abs/gr-qc/9905084')).toBe('https://arxiv.org/html/gr-qc/9905084')
    expect(arxivHtmlUrl('https://arxiv.org/html/2401.12345')).toBeNull()
    expect(arxivHtmlUrl('https://arxiv.org/list/gr-qc/new')).toBeNull()
    expect(arxivHtmlUrl('https://example.com/abs/2401.12345')).toBeNull()
    expect(arxivHtmlUrl('not a url')).toBeNull()
  })
  it('the page script is one self-contained expression that sends nothing anywhere', () => {
    const code = paperModeScript()
    expect(() => new Function(`return ${code}`)).not.toThrow()
    expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|postMessage|\.src\s*=/)
  })
})
