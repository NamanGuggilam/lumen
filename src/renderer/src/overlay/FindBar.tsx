/**
 * ⌘F find bar (overlay card at the page's top-right): type to search the page, Enter / ⇧Enter (or ⌘G / ⇧⌘G) for
 * the next / previous match, Esc closes. Main does the searching (webContents.findInPage) and sends the counts.
 */
import { useEffect, useRef, useState } from 'react'
import { IconClose, IconDown, IconUp } from '../icons'

const api = window.browserAPI

export function FindBarView({ initial, focusSeq, result, onQuery, onClose }: { initial: string; focusSeq: number; result: { active: number; total: number } | null; onQuery(text: string, forward: boolean, findNext: boolean): void; onClose(): void }) {
  const [text, setText] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setText(initial)
    input.current?.focus()
    input.current?.select()
  }, [focusSeq]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = (forward: boolean) => text && onQuery(text, forward, true)
  const count = !text ? '' : !result ? '' : result.total === 0 ? 'No matches' : `${result.active} of ${result.total}`
  return (
    <div className="fb-layer">
      <div className="fb-card" role="search" aria-label="Find in page" data-testid="find-bar">
        <input
          ref={input}
          className="fb-input"
          aria-label="Find in page"
          placeholder="Find in page"
          value={text}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value)
            onQuery(e.target.value, true, false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              step(!e.shiftKey)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            }
          }}
        />
        <span className={'fb-count tnum' + (result?.total === 0 && text ? ' none' : '')} data-testid="find-count" aria-live="polite">
          {count}
        </span>
        <button type="button" className="icon-btn" title="Previous  ⇧⌘G" aria-label="Previous match" disabled={!result?.total} onClick={() => step(false)}>
          <IconUp />
        </button>
        <button type="button" className="icon-btn" title="Next  ⌘G" aria-label="Next match" disabled={!result?.total} onClick={() => step(true)}>
          <IconDown />
        </button>
        <button type="button" className="icon-btn" title="Close  Esc" aria-label="Close find" onClick={onClose}>
          <IconClose />
        </button>
      </div>
    </div>
  )
}

/** The live bar: state from main. */
export function FindLayer({ state, result }: { state: { text: string; focus: number } | null; result: { active: number; total: number } | null }) {
  return (
    <FindBarView
      initial={state?.text ?? ''}
      focusSeq={state?.focus ?? 0}
      result={result}
      onQuery={(text, forward, findNext) => void api.invoke('find:query', { text, forward, findNext })}
      onClose={() => void api.invoke('find:close')}
    />
  )
}
