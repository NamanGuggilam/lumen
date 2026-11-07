/**
 * Extension popups as floating cards (Phase 7). A WebContentsView in the extension's own session, above
 * the overlay (like Peek); the overlay (kind 'extensionPopup') draws the soft frame behind it and catches
 * click-away. Popups never get browserAPI or any Lumen preload: the only preload they can see is whatever
 * the extension library registers on the extension session itself.
 */
import { WebContentsView } from 'electron'
import type { ExtensionPermissionPrompt, ExtensionsUpdate } from '../../shared/extensions'
import type { Rect } from '../../shared/ipc'
import { clampPopupSize, popupRect, POPUP_MIN, type Size } from './popupGeometry'

/** What a window offers the popup host. Implemented by BrowserWindowController. */
export interface PopupWindowPort {
  contentSize(): Size
  /** Native corner radius for the card. */
  radius(): number
  /** Add the view above the overlay and open the 'extensionPopup' overlay. */
  mount(view: WebContentsView): void
  /** Remove the view and close the 'extensionPopup' overlay. */
  unmount(view: WebContentsView): void
  sendFrame(rect: Rect | null): void
  activeTabId(): string | null
  wireInput(wc: Electron.WebContents): void
  pushUpdate(update: ExtensionsUpdate): void
  queuePermission(prompt: ExtensionPermissionPrompt): void
  dismissPermission(requestId: string): void
}

const ports = new Map<number, PopupWindowPort>()
export function registerPopupWindow(windowId: number, port: PopupWindowPort): void {
  ports.set(windowId, port)
}
export function unregisterPopupWindow(windowId: number): void {
  closeExtensionPopup(windowId)
  ports.delete(windowId)
}

interface Open {
  view: WebContentsView
  anchor: Rect
  size: Size
  tabId: string | null
  shown: boolean
  timer: NodeJS.Timeout | null
}
const open = new Map<number, Open>()

/** Popup keeps the minimum size until the page reports its preferred size (or this long passes). */
const FIRST_SIZE_WAIT_MS = 400
const ALLOWED_PROTOCOLS = new Set(['chrome-extension:', 'data:', 'file:', 'http:', 'https:'])

export interface OpenPopupRequest {
  windowId: number
  extensionId: string
  url: string
  session: Electron.Session
  anchor: Rect
}

/** Same shape as OpenPopupRequest (name kept for the extensions core). */
export type ExtensionPopupRequest = OpenPopupRequest

/** Last request (tests read this). */
let last: OpenPopupRequest | null = null
export function lastPopupRequest(): OpenPopupRequest | null {
  return last
}

/** Optional observer (tests / instrumentation); the real host below always runs. */
let observer: ((req: OpenPopupRequest) => void) | null = null
export function setExtensionPopupHost(h: ((req: OpenPopupRequest) => void) | null): void {
  observer = h
}

export function openExtensionPopup(req: OpenPopupRequest): void {
  last = req
  observer?.(req)
  const port = ports.get(req.windowId)
  if (!port) return
  closeExtensionPopup(req.windowId)
  let origin = ''
  try {
    const u = new URL(req.url)
    if (!ALLOWED_PROTOCOLS.has(u.protocol)) return
    origin = u.origin
  } catch {
    return
  }
  const view = new WebContentsView({
    webPreferences: {
      session: req.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      enablePreferredSizeMode: true,
    },
  })
  const wc = view.webContents
  const st: Open = { view, anchor: req.anchor, size: { ...POPUP_MIN }, tabId: port.activeTabId(), shown: false, timer: null }
  open.set(req.windowId, st)
  view.setBackgroundColor('#ffffff')
  view.setBorderRadius(port.radius())
  port.wireInput(wc)

  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e, url) => {
    try {
      if (new URL(url).origin !== origin) e.preventDefault()
    } catch {
      e.preventDefault()
    }
  })
  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      e.preventDefault()
      closeExtensionPopup(req.windowId)
    }
  })
  wc.on('preferred-size-changed', (_e, preferred) => {
    if (open.get(req.windowId) !== st) return
    st.size = clampPopupSize(preferred)
    reveal(req.windowId, port, st)
  })
  wc.on('destroyed', () => {
    if (open.get(req.windowId) === st) closeExtensionPopup(req.windowId)
  })

  view.setVisible(false)
  layout(port, st)
  port.mount(view)
  st.timer = setTimeout(() => reveal(req.windowId, port, st), FIRST_SIZE_WAIT_MS)
  void wc.loadURL(req.url).catch(() => closeExtensionPopup(req.windowId))
}

function layout(port: PopupWindowPort, st: Open): Rect {
  const rect = popupRect(st.anchor, st.size, port.contentSize())
  st.view.setBounds(rect)
  return rect
}

function reveal(windowId: number, port: PopupWindowPort, st: Open): void {
  if (open.get(windowId) !== st) return
  if (st.timer) clearTimeout(st.timer)
  st.timer = null
  const rect = layout(port, st)
  port.sendFrame(rect)
  if (!st.shown) {
    st.shown = true
    st.view.setVisible(true)
    if (!st.view.webContents.isDestroyed()) st.view.webContents.focus()
  }
}

export function closeExtensionPopup(windowId: number): void {
  const st = open.get(windowId)
  if (!st) return
  open.delete(windowId)
  if (st.timer) clearTimeout(st.timer)
  const port = ports.get(windowId)
  port?.sendFrame(null)
  port?.unmount(st.view)
  if (!st.view.webContents.isDestroyed()) st.view.webContents.close()
}

export function isExtensionPopupOpen(windowId: number): boolean {
  return open.has(windowId)
}

/** Tab that was active when the popup opened (the window closes the popup when that changes). */
export function extensionPopupTabId(windowId: number): string | null | undefined {
  return open.get(windowId)?.tabId
}

/** The popup's WebContents (tests, input wiring), or null. */
export function extensionPopupContents(windowId: number): Electron.WebContents | null {
  return open.get(windowId)?.view.webContents ?? null
}

/** Window resized: keep the card inside it. */
export function relayoutExtensionPopup(windowId: number): void {
  const st = open.get(windowId)
  const port = ports.get(windowId)
  if (st && port && st.shown) port.sendFrame(layout(port, st))
}

/** For the core: push the current extension list/badges to every window's chrome, overlay and Settings pages. */
export function broadcastExtensionsUpdate(update: ExtensionsUpdate): void {
  for (const port of ports.values()) port.pushUpdate(update)
}

/** For the core: show a runtime / install permission card in a window. Answer arrives via extensions:respondPermission. */
export function showExtensionPermission(windowId: number, prompt: ExtensionPermissionPrompt): void {
  ports.get(windowId)?.queuePermission(prompt)
}

/** For the core: withdraw a card (e.g. the request was cancelled from the extension side). */
export function hideExtensionPermission(windowId: number, requestId: string): void {
  ports.get(windowId)?.dismissPermission(requestId)
}
