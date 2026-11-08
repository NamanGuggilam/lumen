/// <reference lib="dom" />
/**
 * Built-in passwords, page side (media preload, ISOLATED world; exposes nothing to the page).
 *
 * - Tells main when a sign-in field gains focus (its rect only), loses it, or is typed into (lumen:pw-field).
 * - When a sign-in form is submitted, sends the username + password typed into it (lumen:pw-submit). Main
 *   decides whether to offer saving; it never does so for Incognito Spaces.
 * - Fills the focused sign-in form when main sends lumen:pw-fill (main sends it only to the login's own origin).
 * Never reads a field the owner did not type into or submit, and never runs in the page's main world.
 */
import { ipcRenderer } from 'electron'
import { PW_FIELD_CHANNEL, PW_FILL_CHANNEL, PW_MAX_PASSWORD, PW_MAX_USERNAME, PW_SUBMIT_CHANNEL, type PwFieldMsg } from '../shared/passwordChannels'

const TEXTY = new Set(['text', 'email', 'tel', ''])
const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
const isInput = (el: unknown): el is HTMLInputElement => el instanceof HTMLInputElement
const isPassword = (el: unknown): el is HTMLInputElement => isInput(el) && el.type === 'password' && !el.disabled
const scope = (el: HTMLInputElement): ParentNode => el.form ?? document

const looksLikeUsername = (el: HTMLInputElement) => {
  if (el.disabled || !TEXTY.has(el.type)) return false
  const ac = (el.autocomplete || '').toLowerCase()
  if (ac.includes('username') || ac.includes('email')) return true
  if (el.type === 'email') return true
  return /user|login|email|account|identifier/i.test(`${el.name} ${el.id}`)
}

/** Password fields in the same form (or page) as `el`. */
function passwordsNear(el: HTMLInputElement): HTMLInputElement[] {
  return Array.from(scope(el).querySelectorAll('input')).filter((i): i is HTMLInputElement => isPassword(i) && visible(i))
}

/** The username field that goes with a password field: the nearest text-like input before it (visible, or a hidden one carrying a value). */
function usernameFor(pw: HTMLInputElement): HTMLInputElement | null {
  const inputs = Array.from(scope(pw).querySelectorAll('input')) as HTMLInputElement[]
  const i = inputs.indexOf(pw)
  for (let j = i - 1; j >= 0; j--) {
    const c = inputs[j]!
    if (c.type === 'password') continue
    if (TEXTY.has(c.type) && !c.disabled && (visible(c) || (c.value && looksLikeUsername(c)))) return c
  }
  return Array.from(document.querySelectorAll('input')).find((c): c is HTMLInputElement => isInput(c) && looksLikeUsername(c) && !!c.value) ?? null
}

/** Is this input part of a sign-in? 'password', 'username', or null. */
function loginKind(el: unknown): 'username' | 'password' | null {
  if (!isInput(el) || el.readOnly) return null
  if (el.type === 'password') return el.disabled ? null : 'password'
  if (!looksLikeUsername(el) && !(TEXTY.has(el.type) && passwordsNear(el).some((p) => usernameFor(p) === el))) return null
  // A username field with a password field next to it, or a one-field-per-step sign-in (Google, Microsoft).
  return passwordsNear(el).length > 0 || looksLikeUsername(el) ? 'username' : null
}

const send = (m: PwFieldMsg) => ipcRenderer.send(PW_FIELD_CHANNEL, m)
let focused: HTMLInputElement | null = null
let typedSent = false
let lastUsername = ''

window.addEventListener(
  'focusin',
  (e) => {
    if (!e.isTrusted) return
    const kind = loginKind(e.target)
    if (!kind) return
    const el = e.target as HTMLInputElement
    focused = el
    typedSent = false
    const r = el.getBoundingClientRect()
    send({ kind: 'focus', field: kind, rect: { x: r.x, y: r.y, width: r.width, height: r.height } })
  },
  true,
)
window.addEventListener(
  'focusout',
  (e) => {
    if (focused && e.target === focused) {
      if (loginKind(focused) === 'username' && focused.value) lastUsername = focused.value.slice(0, PW_MAX_USERNAME)
      focused = null
      send({ kind: 'blur' })
    }
  },
  true,
)
window.addEventListener(
  'input',
  (e) => {
    if (!e.isTrusted || e.target !== focused || typedSent) return
    typedSent = true
    send({ kind: 'input' })
  },
  true,
)

// ── submit: offer to save ──
let lastSubmit = ''
let lastSubmitAt = 0
function capture(from: Element | null): void {
  const root: ParentNode = (from instanceof HTMLElement && (from.closest('form') ?? (isInput(from) ? scope(from) : null))) || document
  const pw = Array.from(root.querySelectorAll('input')).find((i): i is HTMLInputElement => isPassword(i) && !!i.value)
  if (!pw || pw.value.length > PW_MAX_PASSWORD) return
  const user = usernameFor(pw)?.value || lastUsername
  const key = `${user}\u0000${pw.value}`
  const now = Date.now()
  if (key === lastSubmit && now - lastSubmitAt < 3000) return
  lastSubmit = key
  lastSubmitAt = now
  ipcRenderer.send(PW_SUBMIT_CHANNEL, { username: user.slice(0, PW_MAX_USERNAME), password: pw.value })
}
window.addEventListener('submit', (e) => e.isTrusted && capture(e.target as Element), true)
window.addEventListener(
  'click',
  (e) => {
    if (!e.isTrusted) return
    const b = (e.target as Element | null)?.closest?.('button, input[type=submit], [role=button]')
    if (b && (b.closest('form')?.querySelector('input[type=password]') || document.querySelector('input[type=password]'))) capture(b)
  },
  true,
)
window.addEventListener(
  'keydown',
  (e) => {
    if (e.isTrusted && e.key === 'Enter' && isPassword(e.target)) capture(e.target)
  },
  true,
)

// ── fill ──
const setValue = (el: HTMLInputElement, v: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
ipcRenderer.on(PW_FILL_CHANNEL, (_e, msg: unknown) => {
  const m = msg as { username?: unknown; password?: unknown } | null
  if (!m || typeof m.username !== 'string' || typeof m.password !== 'string') return
  const active = document.activeElement
  const anchor = isInput(active) && loginKind(active) ? active : focused
  const pw =
    (anchor && (isPassword(anchor) ? anchor : passwordsNear(anchor)[0])) ??
    Array.from(document.querySelectorAll('input')).find((i): i is HTMLInputElement => isPassword(i) && visible(i)) ??
    null
  const user = pw ? usernameFor(pw) : anchor && loginKind(anchor) === 'username' ? anchor : null
  if (user && m.username && !user.readOnly) setValue(user, m.username)
  if (pw) {
    setValue(pw, m.password)
    pw.focus()
  }
})
