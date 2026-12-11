/**
 * Live clippings: a piece of a page (a grade, a score, a status) pinned to the tab bar, kept up to date. You pick
 * the piece by pointing at it; Lumen remembers where on the page it is and reads its text again from an open tab of
 * that page, or by loading the page out of sight. Pure helpers and the two page scripts (they run in an isolated
 * world, expose nothing to the page and send nothing anywhere).
 */
export interface Clipping {
  id: string
  /** The page it was taken from. */
  url: string
  /** The page's title when it was pinned. */
  title: string
  /** The Space it was pinned in (its sign-ins are used to load the page out of sight). */
  spaceId: string
  /** CSS selector of the piece. */
  selector: string
  /** Its text when last read. */
  text: string
  updatedAt: number
  /** The last read did not find the piece (the page changed, or you are signed out). */
  missing?: boolean
}

export const CLIPPINGS_KEY = 'clippings'
export const MAX_CLIPPINGS = 12
export const MAX_CLIP_TEXT = 80
export const MAX_CLIP_SELECTOR = 600

/** One line of at most MAX_CLIP_TEXT characters. */
export function clipText(raw: unknown): string {
  const t = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  return t.length > MAX_CLIP_TEXT ? t.slice(0, MAX_CLIP_TEXT - 1).trimEnd() + '…' : t
}

export function sanitizeClippings(raw: unknown): Clipping[] {
  if (!Array.isArray(raw)) return []
  const out: Clipping[] = []
  for (const c of raw as Record<string, unknown>[]) {
    if (!c || typeof c.id !== 'string' || typeof c.url !== 'string' || !/^https?:\/\//i.test(c.url) || typeof c.selector !== 'string' || !c.selector || c.selector.length > MAX_CLIP_SELECTOR || typeof c.spaceId !== 'string') continue
    out.push({ id: c.id, url: c.url, title: typeof c.title === 'string' ? c.title : '', spaceId: c.spaceId, selector: c.selector, text: clipText(c.text), updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : 0, ...(c.missing === true ? { missing: true } : {}) })
  }
  return out.slice(0, MAX_CLIPPINGS)
}

/** A read of the piece came back: the new text, or (when it was not found) the old text marked missing. */
export function applyClipRead(c: Clipping, text: string | null, now: number): Clipping {
  const t = clipText(text)
  if (!t) return c.missing ? c : { ...c, missing: true }
  const { missing: _gone, ...rest } = c
  return t === c.text && !c.missing ? c : { ...rest, text: t, updatedAt: now }
}

/** Is it time to load the page out of sight? (Not while a read from an open tab is fresh.) */
export function clipIsStale(c: Pick<Clipping, 'updatedAt'>, now: number, refreshMinutes: number, lastTriedAt = 0): boolean {
  const every = refreshMinutes * 60_000
  return now - c.updatedAt >= every && now - lastTriedAt >= every
}

/** Same page: origin, path and query (the fragment does not matter). */
export function sameClipPage(a: string, b: string): boolean {
  try {
    const x = new URL(a)
    const y = new URL(b)
    return x.origin === y.origin && x.pathname === y.pathname && x.search === y.search
  } catch {
    return false
  }
}

/** Reads the piece's text: the string, or null when the selector matches nothing. */
export function clipReadScript(selector: string): string {
  return `(() => { try { const el = document.querySelector(${JSON.stringify(selector)}); return el ? String(el.innerText ?? el.textContent ?? '') : null } catch { return null } })()`
}

/**
 * The picker: the piece under the pointer is outlined; a click pins it, Esc cancels. Resolves to
 * { selector, text } or null. The click never reaches the page.
 */
export function clipPickerScript(): string {
  return `new Promise((resolve) => {
  if (window.__lumenClipPicking) return resolve(null)
  window.__lumenClipPicking = true
  const box = document.createElement('div')
  box.setAttribute('data-lumen-clip-box', '')
  box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #2f7cf6;border-radius:6px;background:rgba(47,124,246,.12);left:0;top:0;width:0;height:0'
  const hint = document.createElement('div')
  hint.setAttribute('data-lumen-clip-hint', '')
  hint.textContent = 'Click the part to pin to the tab bar. Esc to cancel.'
  hint.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:50%;top:14px;transform:translateX(-50%);padding:8px 14px;border-radius:999px;background:rgba(20,20,20,.9);color:#fff;font:500 13px/1.3 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25)'
  document.documentElement.append(box, hint)
  let cur = null
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\\\$&'))
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1 } catch { return false } }
  // A selector that still finds the piece after the page reloads: its own id when it has a stable one, else the
  // path of tags from the nearest ancestor with one (or from the body).
  const stableId = (el) => el.id && !/\\d{4,}|^[0-9]|[:.]/.test(el.id) && unique('#' + esc(el.id))
  const selectorOf = (el) => {
    const parts = []
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (stableId(n)) { parts.unshift('#' + esc(n.id)); break }
      if (n === document.body) { parts.unshift('body'); break }
      const tag = n.tagName.toLowerCase()
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [n]
      parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(n) + 1) + ')' : tag)
    }
    return parts.join(' > ')
  }
  const at = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)
    return el && el !== document.documentElement && el !== document.body ? el : null
  }
  const done = (value) => {
    removeEventListener('mousemove', move, true)
    removeEventListener('click', click, true)
    removeEventListener('mousedown', swallow, true)
    removeEventListener('mouseup', swallow, true)
    removeEventListener('keydown', key, true)
    box.remove()
    hint.remove()
    window.__lumenClipPicking = false
    resolve(value)
  }
  const move = (e) => {
    cur = at(e)
    if (!cur) return void (box.style.width = '0')
    const r = cur.getBoundingClientRect()
    box.style.left = r.left - 2 + 'px'
    box.style.top = r.top - 2 + 'px'
    box.style.width = r.width + 'px'
    box.style.height = r.height + 'px'
  }
  const swallow = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation() }
  const click = (e) => {
    swallow(e)
    const el = at(e) || cur
    if (!el) return done(null)
    const text = String(el.innerText ?? el.textContent ?? '').replace(/\\s+/g, ' ').trim()
    done(text ? { selector: selectorOf(el), text } : null)
  }
  const key = (e) => { if (e.key === 'Escape') { swallow(e); done(null) } }
  addEventListener('mousemove', move, true)
  addEventListener('click', click, true)
  addEventListener('mousedown', swallow, true)
  addEventListener('mouseup', swallow, true)
  addEventListener('keydown', key, true)
})`
}
