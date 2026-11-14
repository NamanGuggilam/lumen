/**
 * The built-in Notes panel, two views:
 *  - This page: a scratchpad for the page you're on (saved as you type), then your other page notes.
 *    Incognito pages get no notes. Click another note to open its page; x deletes it.
 *  - My notes: your own notes, not tied to a page. New note, search, click to edit (saved as you type), delete.
 *    The first line is the title. A note left empty is dropped when you leave it.
 */
import { useEffect, useRef, useState } from 'react'
import { PANEL_STRIP_HEIGHT } from '../../../shared/panels'
import type { NotesUiState, NotesView } from '../../../shared/notes'
import { IconBack, IconClose, IconNewNote, IconSearch, IconTrash } from './icons'

/** Typing → save after this pause. */
export const NOTE_SAVE_DEBOUNCE_MS = 400

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** "Today 14:05", "Yesterday", or a date: when a note was last edited. */
export function editedLabel(at: number, now = Date.now()): string {
  const d = new Date(at)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000)
  if (diff === 0) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
}

/** Text saved after a pause; flushed when the target changes or the editor goes away. */
function useDebouncedSave(save: (target: string, text: string) => void) {
  const pending = useRef<{ target: string; text: string; timer: number } | null>(null)
  const flush = () => {
    const p = pending.current
    if (!p) return
    window.clearTimeout(p.timer)
    pending.current = null
    save(p.target, p.text)
  }
  const queue = (target: string, text: string) => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = { target, text, timer: window.setTimeout(flush, NOTE_SAVE_DEBOUNCE_MS) }
  }
  useEffect(() => flush, []) // eslint-disable-line react-hooks/exhaustive-deps
  return { flush, queue }
}

export interface NotesPanelProps {
  state: NotesUiState
  onSave(key: string, text: string): void
  onOpen(key: string): void
  onDelete(key: string): void
  onView?(view: NotesView): void
  onNewNote?(): void
  onOpenNote?(id: string | null): void
  onSaveNote?(id: string, text: string): void
  onDeleteNote?(id: string): void
  onQuery?(query: string): void
}

export function NotesPanel(p: NotesPanelProps) {
  const view = p.state.view ?? 'page'
  return (
    <div className="rl nt" data-testid="notes-panel" style={{ top: PANEL_STRIP_HEIGHT }}>
      <div className="nt-switch" role="tablist" aria-label="Notes">
        {(['page', 'mine'] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={`nt-switch-btn${view === v ? ' active' : ''}`} data-testid={`notes-view-${v}`} onClick={() => view !== v && p.onView?.(v)}>
            {v === 'page' ? 'This page' : 'My notes'}
          </button>
        ))}
      </div>
      {view === 'page' ? <PageNotes {...p} /> : <MyNotes {...p} />}
    </div>
  )
}

function PageNotes({ state, onSave, onOpen, onDelete }: NotesPanelProps) {
  const cur = state.current
  const [text, setText] = useState(cur?.text ?? '')
  const { flush, queue } = useDebouncedSave(onSave)
  // Another page: save what was typed for the last one, then show this page's note.
  useEffect(() => {
    flush()
    setText(cur?.text ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.key])

  return (
    <>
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
              setText(e.target.value)
              queue(cur.key, e.target.value)
            }}
            onBlur={flush}
          />
        </div>
      )}
      {state.recent.length > 0 && (
        <>
          <p className="caps rl-head nt-other">Other page notes</p>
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
    </>
  )
}

function MyNotes(p: NotesPanelProps) {
  const open = p.state.open
  return open ? <NoteEditor key={open.id} note={open} {...p} /> : <NoteList {...p} />
}

function NoteList({ state, onNewNote, onOpenNote, onDeleteNote, onQuery }: NotesPanelProps) {
  const [query, setQuery] = useState(state.query ?? '')
  const timer = useRef<number | null>(null)
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), [])
  const mine = state.mine ?? []
  return (
    <>
      <div className="nt-bar">
        <label className="nt-search">
          <IconSearch />
          <input
            className="nt-search-input"
            data-testid="my-notes-search"
            placeholder="Search notes"
            value={query}
            onChange={(e) => {
              const q = e.target.value
              setQuery(q)
              if (timer.current) window.clearTimeout(timer.current)
              timer.current = window.setTimeout(() => onQuery?.(q), 150)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                setQuery('')
                onQuery?.('')
              }
            }}
          />
        </label>
        <button className="icon-btn" data-testid="my-note-new" title="New note (⇧⌘E)" aria-label="New note" onClick={() => onNewNote?.()}>
          <IconNewNote />
        </button>
      </div>
      {mine.length === 0 ? (
        <p className="rl-empty">{state.query ? 'No notes match.' : 'No notes yet. Start one with the pencil, or press ⇧⌘E anywhere.'}</p>
      ) : (
        <ul className="rl-list">
          {mine.map((n) => (
            <li key={n.id} className="rl-row" data-testid="my-note-item">
              <button className="rl-open" onClick={() => onOpenNote?.(n.id)}>
                <span className="rl-text">
                  <span className="rl-title">{n.title}</span>
                  <span className="rl-host">
                    {editedLabel(n.updatedAt)}
                    {n.snippet ? ` · ${n.snippet}` : ''}
                  </span>
                </span>
              </button>
              <button className="icon-btn rl-remove" aria-label={`Delete note ${n.title}`} title="Delete note" onClick={() => onDeleteNote?.(n.id)}>
                <IconClose />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function NoteEditor({ note, onOpenNote, onSaveNote, onDeleteNote }: NotesPanelProps & { note: NonNullable<NotesUiState['open']> }) {
  const [text, setText] = useState(note.text)
  const { flush, queue } = useDebouncedSave((id, t) => onSaveNote?.(id, t))
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  return (
    <div className="nt-editor">
      <div className="nt-bar">
        <button
          className="icon-btn"
          data-testid="my-note-back"
          title="All notes"
          aria-label="All notes"
          onClick={() => {
            flush()
            onOpenNote?.(null)
          }}
        >
          <IconBack />
        </button>
        <span className="nt-edited">Edited {editedLabel(note.updatedAt)}</span>
        <button className="icon-btn" data-testid="my-note-delete" title="Delete note" aria-label="Delete note" onClick={() => onDeleteNote?.(note.id)}>
          <IconTrash />
        </button>
      </div>
      <textarea
        ref={ref}
        className="nt-text nt-text-full"
        data-testid="my-note-text"
        placeholder="Title on the first line, then anything…"
        value={text}
        spellCheck
        onChange={(e) => {
          setText(e.target.value)
          queue(note.id, e.target.value)
        }}
        onBlur={flush}
      />
    </div>
  )
}
