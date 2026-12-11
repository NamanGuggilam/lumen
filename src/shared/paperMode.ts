/**
 * Paper mode: on a research paper's web page, pointing at a citation, an equation number, a figure or table
 * reference or a footnote mark shows what it points to in a small card, so you keep your place. The script runs in
 * an isolated world of the tab (it exposes nothing to the page and sends nothing anywhere). Pure builders here.
 */

/** arXiv's web version of a paper (arxiv.org/html/<id>) for an abstract or PDF address, else null. */
export function arxivHtmlUrl(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (!/^(www\.|export\.)?arxiv\.org$/i.test(u.hostname)) return null
  const m = /^\/(?:abs|pdf)\/((?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?)(?:\.pdf)?\/?$/i.exec(u.pathname)
  return m ? `https://arxiv.org/html/${m[1]}` : null
}

/** How long the pointer rests on a reference before its card shows, and how long the card stays after it leaves. */
export const PAPER_SHOW_MS = 180
export const PAPER_HIDE_MS = 220

/**
 * The script. Returns 'on' (a paper: previews are active), 'off' (not a paper) or 'again' (already running).
 * A page counts as a paper when it carries the scholarly meta tags publishers use (citation_title and friends), is
 * LaTeXML output (arXiv's web versions, ar5iv), or is on arxiv.org.
 */
export function paperModeScript(showMs = PAPER_SHOW_MS, hideMs = PAPER_HIDE_MS): string {
  return `(() => {
  if (window.__lumenPaper) return 'again'
  const paper = !!document.querySelector('meta[name="citation_title"], meta[name="citation_doi"], meta[name="citation_arxiv_id"], meta[name="dc.identifier"][content^="doi:"], .ltx_document, .ltx_page_main') || /(^|\\.)arxiv\\.org$|(^|\\.)ar5iv\\./i.test(location.hostname)
  if (!paper) return 'off'
  window.__lumenPaper = true
  const SHOW = ${Math.round(showMs)}, HIDE = ${Math.round(hideMs)}
  let card = null, showT = 0, hideT = 0, from = null

  const kindOf = (el) => {
    const id = el.id || ''
    const cls = typeof el.className === 'string' ? el.className : ''
    if (/(^|[._-])(eq|equ|equation|disp|formula|E\\d)/i.test(id) || /equation|disp-formula|ltx_eqn/i.test(cls) || el.querySelector('math, mjx-container, .MathJax, .katex-display')) return 'Equation'
    if (/(^|[._-])(fig|F\\d)/i.test(id) || el.tagName === 'FIGURE' && !el.querySelector('table')) return 'Figure'
    if (/(^|[._-])(tab|tbl|T\\d)/i.test(id) || el.querySelector(':scope > table, :scope table.ltx_tabular')) return 'Table'
    if (/(^|[._-])(fn|note|footnote)/i.test(id) || /footnote/i.test(cls)) return 'Note'
    return 'Reference'
  }
  // What a same-page link points to, when that is something small enough to show (never a section or a heading).
  const targetOf = (a) => {
    const href = a.getAttribute('href') || ''
    let hash = ''
    if (href.startsWith('#')) hash = href.slice(1)
    else { try { const u = new URL(a.href); if (u.origin + u.pathname + u.search === location.origin + location.pathname + location.search) hash = u.hash.slice(1) } catch { return null } }
    if (!hash) return null
    let el = null
    try { el = document.getElementById(decodeURIComponent(hash)) } catch { el = document.getElementById(hash) }
    if (!el || el.contains(a)) return null
    if (/^(H[1-6]|SECTION|ARTICLE|MAIN|BODY|NAV|HEADER|FOOTER|ASIDE)$/.test(el.tagName)) return null
    if (el.querySelector('h1, h2, h3, section')) return null
    // An empty anchor marks its parent (old-style <a name>): show the parent instead.
    if (!el.textContent.trim() && !el.querySelector('img, svg, math, mjx-container')) el = el.parentElement
    if (!el || el === document.body || el.contains(a) || !(el.textContent.trim() || el.querySelector('img, svg, math, mjx-container'))) return null
    return el
  }
  const copyOf = (el) => {
    const c = el.cloneNode(true)
    c.removeAttribute('id')
    for (const n of c.querySelectorAll('[id]')) n.removeAttribute('id')
    c.style.margin = '0'
    // A table row or cell on its own would lose its layout: give it a table to live in.
    if (el.tagName === 'TR' || el.tagName === 'TD' || el.tagName === 'TH' || el.tagName === 'TBODY') {
      const t = document.createElement('table')
      t.className = (el.closest('table') || {}).className || ''
      t.style.cssText = 'width:100%;margin:0;border:0'
      const b = el.tagName === 'TBODY' ? c : document.createElement('tbody')
      if (el.tagName === 'TR') b.appendChild(c)
      else if (el.tagName !== 'TBODY') { const r = document.createElement('tr'); r.appendChild(c); b.appendChild(r) }
      t.appendChild(b)
      return t
    }
    if (el.tagName === 'LI' || el.tagName === 'DD' || el.tagName === 'DT') { const d = document.createElement('div'); d.className = c.className; while (c.firstChild) d.appendChild(c.firstChild); return d }
    return c
  }
  const hide = () => { clearTimeout(showT); clearTimeout(hideT); if (card) card.remove(); card = null; from = null }
  const show = (a, el) => {
    hide()
    from = a
    const bg = [document.body, document.documentElement].map((n) => getComputedStyle(n).backgroundColor).find((c) => c && !/rgba\\(.*, 0\\)|transparent/.test(c)) || '#ffffff'
    const fg = getComputedStyle(document.body).color || '#111111'
    card = document.createElement('div')
    card.setAttribute('data-lumen-paper-card', kindOf(el))
    card.setAttribute('role', 'tooltip')
    card.style.cssText = 'position:fixed;z-index:2147483646;box-sizing:border-box;max-width:min(520px,calc(100vw - 24px));max-height:min(340px,calc(100vh - 24px));overflow:auto;padding:10px 14px 12px;border-radius:10px;font-size:14px;line-height:1.45;text-align:left;box-shadow:0 8px 28px rgba(0,0,0,.22),0 0 0 1px rgba(128,128,128,.35);background:' + bg + ';color:' + fg
    const label = document.createElement('div')
    label.textContent = kindOf(el)
    label.style.cssText = 'font:600 11px/1.4 system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;opacity:.55;margin:0 0 4px'
    card.appendChild(label)
    card.appendChild(copyOf(el))
    card.addEventListener('mouseenter', () => clearTimeout(hideT))
    card.addEventListener('mouseleave', () => { hideT = setTimeout(hide, HIDE) })
    document.documentElement.appendChild(card)
    const r = a.getBoundingClientRect(), c = card.getBoundingClientRect()
    const below = r.bottom + 6 + c.height <= innerHeight - 8 || r.top < c.height + 14
    card.style.top = Math.max(8, below ? Math.min(r.bottom + 6, innerHeight - c.height - 8) : r.top - c.height - 6) + 'px'
    card.style.left = Math.max(8, Math.min(r.left, innerWidth - c.width - 12)) + 'px'
  }
  document.addEventListener('mouseover', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null
    if (!a || (card && card.contains(a))) return
    if (a === from) return clearTimeout(hideT)
    const el = targetOf(a)
    if (!el) return
    clearTimeout(showT)
    showT = setTimeout(() => show(a, el), SHOW)
  }, true)
  document.addEventListener('mouseout', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null
    if (!a) return
    clearTimeout(showT)
    if (a === from) { clearTimeout(hideT); hideT = setTimeout(hide, HIDE) }
  }, true)
  addEventListener('scroll', () => card && !card.matches(':hover') && hide(), { passive: true, capture: true })
  addEventListener('keydown', (e) => e.key === 'Escape' && hide(), true)
  addEventListener('popstate', hide)
  return 'on'
})()`
}
