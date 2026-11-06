import { useCallback, useEffect, useRef, useState } from 'react'
import { COMMIT_DEBOUNCE_MS } from './constants'

/**
 * Local draft for fast controls (sliders, text). Edits show immediately and are
 * committed (trailing debounce) so main isn't flooded; `flush` commits now.
 * When the external value changes and nothing is pending, the draft follows it.
 */
export function useDraft<T>(value: T, commit: (v: T) => void, wait = COMMIT_DEBOUNCE_MS): [T, (v: T) => void, () => void] {
  const [draft, setDraft] = useState(value)
  const pending = useRef<{ v: T } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const commitRef = useRef(commit)
  commitRef.current = commit

  useEffect(() => {
    if (!pending.current) setDraft(value)
  }, [value])

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const p = pending.current
    pending.current = null
    if (p) commitRef.current(p.v)
  }, [])

  const set = useCallback(
    (v: T) => {
      setDraft(v)
      pending.current = { v }
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, wait)
    },
    [flush, wait],
  )

  useEffect(() => flush, [flush])
  return [draft, set, flush]
}
