/**
 * "Save anyway?" guard for theme colours: a change that would push text below WCAG AA asks
 * first instead of applying silently (window/card colour pickers and applying a theme file).
 */
import { useState } from 'react'
import { contrastIssues, type BaseTokens, type ThemeColors, type ThemeMode } from '../../../shared/theme'

/** The built-in tokens for both modes, unaffected by the user's colours (`.tokens-base` opts out). */
export function readBaseTokens(): Record<ThemeMode, BaseTokens> {
  const read = (mode: ThemeMode): BaseTokens => {
    const el = document.createElement('div')
    el.className = `theme-${mode} tokens-base`
    el.hidden = true
    document.body.appendChild(el)
    const cs = getComputedStyle(el)
    const v = (n: string) => cs.getPropertyValue(n).trim()
    const t = { bg: v('--bg'), surface: v('--surface'), text: v('--text'), textSecondary: v('--text-secondary') }
    el.remove()
    return t
  }
  return { light: read('light'), dark: read('dark') }
}

export function issuesFor(colors: ThemeColors): string[] {
  return contrastIssues(colors, readBaseTokens())
}

export const CONTRAST_PROMPT = 'Some text may be hard to read. Save anyway?'

/** Inline confirm (never window.confirm), listing what fails. */
export function ContrastConfirm({ issues, onConfirm, onCancel, confirmLabel = 'Save anyway' }: { issues: string[]; onConfirm: () => void; onCancel: () => void; confirmLabel?: string }) {
  return (
    <div className="st-contrast" role="alertdialog" aria-label={CONTRAST_PROMPT}>
      <span className="st-note st-note-error">{CONTRAST_PROMPT}</span>
      <span className="st-dim">Below 4.5:1: {issues.join('; ')}</span>
      <span className="st-actions">
        <button type="button" className="btn btn-secondary st-small st-danger" autoFocus onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="btn btn-ghost st-small" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </div>
  )
}

/** Holds one pending action that failed the check until the user confirms or cancels. */
export function useContrastGuard(): {
  pending: { issues: string[]; run: () => void } | null
  guard: (colors: ThemeColors, run: () => void) => void
  confirm: () => void
  cancel: () => void
} {
  const [pending, setPending] = useState<{ issues: string[]; run: () => void } | null>(null)
  return {
    pending,
    guard: (colors, run) => {
      const issues = issuesFor(colors)
      if (issues.length) setPending({ issues, run })
      else {
        setPending(null)
        run()
      }
    },
    confirm: () => {
      pending?.run()
      setPending(null)
    },
    cancel: () => setPending(null),
  }
}
