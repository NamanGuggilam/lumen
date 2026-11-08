/**
 * The built-in Notes panel: a scratchpad for the page you're on (saved as you type), then your other notes.
 * Incognito pages get no notes. Click another note to open its page; x deletes it.
 */
import { useEffect, useRef, useState } from 'react'
import { PANEL_STRIP_HEIGHT } from '../../../shared/panels'
import type { NotesUiState } from '../../../shared/notes'
import { IconClose } from './icons'

/** Typing → save after this pause. */
export const NOTE_SAVE_DEBOUNCE_MS = 400

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function NotesPanel({ state, onSave, onOpen, onDelete }: { state: NotesUiState; onSave(key: string, text: string): void; onOpen(key: string): void; onDelete(key: string): void }) {
  const cur = state.current
  const [text, setText] = useState(cur?.text ?? '')
  const pending = useRef<{ key: string; text: string; timer: number } | null>(null)
  const flush = () => {
    const p = pending.current
    if (!p) return
    window.clearTimeout(p.timer)
    pending.current = null
    onSave(p.key, p.text)
  }
  // Another page: save what was typed for the last one, then show this page's note.
  useEffect(() => {
    flush()
    setText(cur?.text ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.key])
  useEffect(() => flush, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rl nt" data-testid="notes-panel" style={{ top: PANEL_STRIP_HEIGHT }}>
      <p className="caps rl-head">Notes</p>
      {!cur ? (
        <p className="rl-empty">Open a web page to take notes on it.</p>
      ) : cur.private ? (
        <p className="rl-empty">Notes are off in Incognito Spaces.</p>
      ) : (
        <div className="nt-current">
          <span className="nt-title" title={cur.url}>
            {cur.title}
          </span>
          <span className="rl-host">{host(cur.url)}</span>
          <textarea
            className="nt-text"
            data-testid="note-text"
            placeholder="Notes on this page…"
            value={text}
            spellCheck
            onChange={(e) => {
              const v = e.target.value
              setText(v)
              if (pending.current) window.clearTimeout(pending.current.timer)
              const key = cur.key
              pending.current = { key, text: v, timer: window.setTimeout(flush, NOTE_SAVE_DEBOUNCE_MS) }
            }}
            onBlur={flush}
          />
        </div>
      )}
      {state.recent.length > 0 && (
        <>
          <p className="caps rl-head nt-other">Other notes</p>
          <ul className="rl-list">
            {state.recent.map((n) => (
              <li key={n.key} className="rl-row" data-testid="note-item" title={n.url}>
                <button className="rl-open" onClick={() => onOpen(n.key)}>
                  <span className="rl-text">
                    <span className="rl-title">{n.title}</span>
                    <span className="rl-host">{n.preview || host(n.url)}</span>
                  </span>
                </button>
                <button className="icon-btn rl-remove" aria-label={`Delete note for ${n.title}`} title="Delete note" onClick={() => onDelete(n.key)}>
                  <IconClose />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
