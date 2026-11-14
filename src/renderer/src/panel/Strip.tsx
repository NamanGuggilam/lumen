import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import type { ID, PanelDef } from '../../../shared/model'
import { nextPanelSize, PANEL_SIZE_LABELS, PANEL_STRIP_HEIGHT, type PanelForm, type PanelSize } from '../../../shared/panels'
import { IconAdd, IconClose, IconCollapse, IconExpand, IconMusic, IconNotes, IconReadLater, IconSite } from './icons'
import type { ReactNode } from 'react'

export interface StripProps {
  panels: PanelDef[]
  activeId: ID | null
  form: PanelForm
  canAddMusic: boolean
  onSelect(id: ID): void
  onContextMenu(id: ID): void
  /** The hover remove button on a site you added (built-in panels have none). The toast offers Undo. */
  onRemove?(id: ID): void
  onOpenAdd(): void
  onCloseForm(): void
  onAdd(url: string, title: string): void
  onAddMusic(): void
  onRename(id: ID, title: string): void
  /** Drag on the left-edge handle; `width` is the requested panel width. */
  onResize?(width: number): void
  currentWidth?: number
  /** Size the active panel is shown at; the Expand button cycles Mini → Wide → Full → Mini. */
  size?: PanelSize
  onSetSize?(size: PanelSize): void
  /** Drawn under the strip when the active panel has no web view (the built-in Read Later list). */
  body?: ReactNode
  /** Extra buttons for the active panel (e.g. Claude's "Ask about this page"), before the Expand button. */
  actions?: ReactNode
}

function Favicon({ def }: { def: PanelDef }) {
  const [failed, setFailed] = useState(false)
  if (def.faviconUrl && !failed) {
    return <img className="pn-fav" src={def.faviconUrl} alt="" onError={() => setFailed(true)} />
  }
  return def.kind === 'music' ? <IconMusic /> : def.kind === 'readLater' ? <IconReadLater /> : def.kind === 'notes' ? <IconNotes /> : <IconSite />
}

function UrlForm({ onSubmit, onCancel, canAddMusic, onAddMusic }: {
  onSubmit(url: string, title: string): void
  onCancel(): void
  canAddMusic: boolean
  onAddMusic(): void
}) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (url.trim()) onSubmit(url, title)
  }
  return (
    <form className="pn-form" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <p className="caps">Add a site</p>
      <input ref={ref} className="input" placeholder="Address" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="input" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="pn-form-actions">
        {canAddMusic && (
          <button type="button" className="btn btn-ghost" onClick={onAddMusic}>
            Add Music
          </button>
        )}
        <span className="pn-spacer" />
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!url.trim()}>
          Add
        </button>
      </div>
    </form>
  )
}

function RenameForm({ def, onSubmit, onCancel }: { def: PanelDef; onSubmit(title: string): void; onCancel(): void }) {
  const [title, setTitle] = useState(def.title)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  return (
    <form
      className="pn-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim()) onSubmit(title)
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <p className="caps">Rename</p>
      <input ref={ref} className="input" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
      <div className="pn-form-actions">
        <span className="pn-spacer" />
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
          Save
        </button>
      </div>
    </form>
  )
}

/** Mini → Wide → Full → Mini. At Full the icon flips to "collapse". Esc also steps down (handled in main). */
export function ExpandButton({ size, onSetSize }: { size: PanelSize; onSetSize(size: PanelSize): void }) {
  const next = nextPanelSize(size)
  const label = next === 'mini' ? 'Back to Mini' : `Expand to ${PANEL_SIZE_LABELS[next]}`
  return (
    <button className="icon-btn" title={`${label} (Esc steps down)`} aria-label={label} data-size={size} onClick={() => onSetSize(next)}>
      {size === 'full' ? <IconCollapse /> : <IconExpand />}
    </button>
  )
}

/** The panel frame: switcher strip on top, form area / web view area below. */
export function PanelStrip(p: StripProps) {
  const drag = useRef<{ x: number; w: number } | null>(null)
  const renaming = p.form?.kind === 'rename' ? p.panels.find((d) => d.id === (p.form as { id: ID }).id) : undefined

  // The drag is tracked on the window (screen coordinates): the frame view itself moves and resizes while dragging,
  // which can drop element pointer capture.
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // best-effort
    }
    const id = e.pointerId
    drag.current = { x: e.screenX, w: p.currentWidth ?? window.innerWidth }
    const move = (ev: globalThis.PointerEvent) => {
      const d = drag.current
      if (d && ev.pointerId === id) p.onResize?.(d.w + (d.x - ev.screenX)) // handle is on the left edge: dragging left widens
    }
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== id) return
      drag.current = null
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
  }

  return (
    <div className="pn-frame">
      <div className="pn-resize no-drag" onPointerDown={down} role="separator" aria-orientation="vertical" aria-label="Resize panel" />
      <div className="pn-strip" style={{ height: PANEL_STRIP_HEIGHT }}>
        {p.panels.map((d) => {
          const removable = !!p.onRemove && !d.builtin && d.kind !== 'readLater' && d.kind !== 'notes'
          return (
            <span key={d.id} className="pn-tab-wrap">
              <button
                className={`pn-tab${d.id === p.activeId ? ' active' : ''}`}
                title={d.title}
                aria-label={d.title}
                aria-pressed={d.id === p.activeId}
                onClick={() => p.onSelect(d.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  p.onContextMenu(d.id)
                }}
              >
                <Favicon def={d} />
              </button>
              {removable && (
                <button className="pn-tab-x" title={`Remove ${d.title}`} aria-label={`Remove ${d.title}`} onClick={() => p.onRemove?.(d.id)}>
                  <IconClose />
                </button>
              )}
            </span>
          )
        })}
        <button className="icon-btn" title="Add a site" aria-label="Add a site" onClick={p.onOpenAdd}>
          <IconAdd />
        </button>
        {(p.actions || (p.size && p.onSetSize)) && <span className="pn-spacer" />}
        {p.actions}
        {p.size && p.onSetSize && <ExpandButton size={p.size} onSetSize={p.onSetSize} />}
      </div>
      {p.form?.kind === 'add' && (
        <UrlForm onSubmit={p.onAdd} onCancel={p.onCloseForm} canAddMusic={p.canAddMusic} onAddMusic={p.onAddMusic} />
      )}
      {renaming && <RenameForm def={renaming} onSubmit={(t) => p.onRename(renaming.id, t)} onCancel={p.onCloseForm} />}
      {!p.form && p.body}
    </div>
  )
}
