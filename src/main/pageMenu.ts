/**
 * The right-click menu on a web page (Chrome's items, in Chrome's order). Pure: `buildPageMenu` turns Electron's
 * context-menu params into items with an action; BrowserWindowController runs the action. Unit-tested.
 */

/** The subset of Electron's ContextMenuParams the menu reads. */
export interface PageMenuParams {
  x: number
  y: number
  linkURL: string
  srcURL: string
  mediaType: 'none' | 'image' | 'audio' | 'video' | 'canvas' | 'file' | 'plugin'
  selectionText: string
  isEditable: boolean
  misspelledWord: string
  dictionarySuggestions: string[]
  editFlags: { canUndo: boolean; canRedo: boolean; canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean }
  pageURL: string
}

export type PageMenuAction =
  | { kind: 'openTab'; url: string }
  | { kind: 'openSplit'; url: string }
  | { kind: 'openIncognito'; url: string }
  | { kind: 'copyText'; text: string }
  | { kind: 'download'; url: string }
  | { kind: 'copyImage' }
  | { kind: 'search'; text: string }
  | { kind: 'lookUp' }
  | { kind: 'replaceMisspelling'; word: string }
  | { kind: 'addToDictionary'; word: string }
  | { kind: 'edit'; op: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle' | 'selectAll' }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'reload' }
  | { kind: 'savePage' }
  | { kind: 'print' }
  | { kind: 'viewSource' }
  | { kind: 'askClaude' }
  | { kind: 'inspect' }

export interface PageMenuItem {
  label: string
  action?: PageMenuAction
  disabled?: boolean
  separator?: boolean
}

export interface PageMenuContext {
  canGoBack: boolean
  canGoForward: boolean
  /** Shown name of the search engine ("Google"), for "Search Google for …". */
  engineName: string
  platform: string
}

/** Google Lens results for an image address (the image is fetched by Google, not uploaded by Lumen). */
export function lensUrl(imageUrl: string): string {
  return `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imageUrl)}`
}

/** Longest selection quoted in "Search … for “…”". */
export const MENU_QUOTE_MAX = 32
/** Spelling suggestions offered (Chrome shows up to 3-5). */
export const MENU_SUGGESTIONS_MAX = 5

const quote = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > MENU_QUOTE_MAX ? t.slice(0, MENU_QUOTE_MAX - 1) + '…' : t
}
const SEP: PageMenuItem = { label: '', separator: true }
const isWeb = (u: string) => /^(https?|data|blob|file):/i.test(u)

export function buildPageMenu(p: PageMenuParams, ctx: PageMenuContext): PageMenuItem[] {
  const groups: PageMenuItem[][] = []
  const link = p.linkURL && /^(https?|file|mailto):/i.test(p.linkURL) ? p.linkURL : ''
  const selection = p.selectionText.trim()

  if (p.isEditable && p.misspelledWord) {
    const sugg = p.dictionarySuggestions.slice(0, MENU_SUGGESTIONS_MAX)
    groups.push([
      ...(sugg.length ? sugg.map((w): PageMenuItem => ({ label: w, action: { kind: 'replaceMisspelling', word: w } })) : [{ label: 'No Guesses Found', disabled: true }]),
      { label: 'Add to Dictionary', action: { kind: 'addToDictionary', word: p.misspelledWord } },
    ])
  }

  if (link && !link.startsWith('mailto:')) {
    groups.push([
      { label: 'Open Link in New Tab', action: { kind: 'openTab', url: link } },
      { label: 'Open Link in Split View', action: { kind: 'openSplit', url: link } },
      { label: 'Open Link in Incognito Tab', action: { kind: 'openIncognito', url: link } },
    ])
    groups.push([
      { label: 'Download Linked File', action: { kind: 'download', url: link } },
      { label: 'Copy Link Address', action: { kind: 'copyText', text: link } },
    ])
  } else if (link) {
    groups.push([{ label: 'Copy Email Address', action: { kind: 'copyText', text: link.replace(/^mailto:/i, '').split('?')[0]! } }])
  }

  if (p.mediaType === 'image' && p.srcURL) {
    groups.push([
      ...(isWeb(p.srcURL) ? [{ label: 'Open Image in New Tab', action: { kind: 'openTab', url: p.srcURL } } as PageMenuItem] : []),
      // Google Lens, as in Chrome: Google fetches the image by its address, so only images with a public web address.
      ...(isWeb(p.srcURL) ? [{ label: 'Search Image with Google Lens', action: { kind: 'openTab', url: lensUrl(p.srcURL) } } as PageMenuItem] : []),
      { label: 'Download Image', action: { kind: 'download', url: p.srcURL } },
      { label: 'Copy Image', action: { kind: 'copyImage' } },
      { label: 'Copy Image Address', action: { kind: 'copyText', text: p.srcURL } },
    ])
  } else if ((p.mediaType === 'video' || p.mediaType === 'audio') && p.srcURL && !p.srcURL.startsWith('blob:')) {
    const what = p.mediaType === 'video' ? 'Video' : 'Audio'
    groups.push([
      { label: `Open ${what} in New Tab`, action: { kind: 'openTab', url: p.srcURL } },
      { label: `Download ${what}`, action: { kind: 'download', url: p.srcURL } },
      { label: `Copy ${what} Address`, action: { kind: 'copyText', text: p.srcURL } },
    ])
  }

  if (p.isEditable) {
    const f = p.editFlags
    groups.push([
      { label: 'Undo', action: { kind: 'edit', op: 'undo' }, disabled: !f.canUndo },
      { label: 'Redo', action: { kind: 'edit', op: 'redo' }, disabled: !f.canRedo },
    ])
    groups.push([
      { label: 'Cut', action: { kind: 'edit', op: 'cut' }, disabled: !f.canCut },
      { label: 'Copy', action: { kind: 'edit', op: 'copy' }, disabled: !f.canCopy },
      { label: 'Paste', action: { kind: 'edit', op: 'paste' }, disabled: !f.canPaste },
      { label: 'Paste and Match Style', action: { kind: 'edit', op: 'pasteAndMatchStyle' }, disabled: !f.canPaste },
      { label: 'Select All', action: { kind: 'edit', op: 'selectAll' }, disabled: !f.canSelectAll },
    ])
  } else if (selection) {
    groups.push([{ label: 'Copy', action: { kind: 'edit', op: 'copy' } }])
  }

  if (selection) {
    groups.push([
      { label: `Search ${ctx.engineName} for “${quote(selection)}”`, action: { kind: 'search', text: selection } },
      ...(ctx.platform === 'darwin' ? [{ label: `Look Up “${quote(selection)}”`, action: { kind: 'lookUp' } } as PageMenuItem] : []),
    ])
  }

  // Nothing under the pointer but the page itself: page actions.
  if (!link && !selection && !p.isEditable && p.mediaType === 'none') {
    groups.push([
      { label: 'Back', action: { kind: 'back' }, disabled: !ctx.canGoBack },
      { label: 'Forward', action: { kind: 'forward' }, disabled: !ctx.canGoForward },
      { label: 'Reload', action: { kind: 'reload' } },
    ])
    groups.push([
      { label: 'Save Page As…', action: { kind: 'savePage' } },
      { label: 'Print…', action: { kind: 'print' } },
      { label: 'Ask Claude About This Page', action: { kind: 'askClaude' } },
    ])
    groups.push([{ label: 'View Page Source', action: { kind: 'viewSource' } }])
  }

  groups.push([{ label: 'Inspect', action: { kind: 'inspect' } }])
  const out: PageMenuItem[] = []
  for (const g of groups) {
    if (!g.length) continue
    if (out.length) out.push(SEP)
    out.push(...g)
  }
  return out
}
