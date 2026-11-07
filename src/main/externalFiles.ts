/**
 * Files opened with Lumen from Finder or other apps (Info.plist document types): .html/.htm/.xhtml open as
 * file:// pages, .webloc (a plist with a URL key) opens its URL. Unknown or unreadable files open nothing.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'

const HTML_EXTS = new Set(['.html', '.htm', '.xhtml', '.shtml'])

/** XML-plist .webloc -> its URL (pure). Binary plists return null (handled with plutil). */
export function urlFromWeblocXml(xml: string): string | null {
  const m = /<key>\s*URL\s*<\/key>\s*<string>([^<]*)<\/string>/i.exec(xml)
  if (!m) return null
  const url = m[1]!.trim().replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  return /^https?:\/\//i.test(url) ? url : null
}

/** URL to open for a file Lumen was asked to open, or null. Only http(s) from .webloc; file:// for HTML. */
export function urlForOpenedFile(path: string, run: (cmd: string, args: string[]) => string = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 3000 })): string | null {
  const ext = extname(path).toLowerCase()
  if (HTML_EXTS.has(ext)) return pathToFileURL(path).href
  if (ext !== '.webloc') return null
  try {
    const fromXml = urlFromWeblocXml(readFileSync(path, 'utf8'))
    if (fromXml) return fromXml
  } catch {
    /* unreadable */
  }
  try {
    // Binary plists (Safari writes these): let macOS read the URL key.
    const url = run('plutil', ['-extract', 'URL', 'raw', '-o', '-', path]).trim()
    return /^https?:\/\//i.test(url) ? url : null
  } catch {
    return null
  }
}
