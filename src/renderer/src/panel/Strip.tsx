import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import type { ID, NowPlaying, PanelDef } from '../../../shared/model'
import { nextPanelSize, PANEL_SIZE_LABELS, PANEL_STRIP_HEIGHT, type PanelForm, type PanelSize } from '../../../shared/panels'
import { IconHistory, IconAdd, IconClose, IconCollapse, IconExpand, IconMusic, IconNext, IconNotes, IconPause, IconPlay, IconPrev, IconReadLater, IconSite } from './icons'
import type { ReactNode } from 'react'
import { badgeText } from '../../../shared/favorites'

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
  /** A site (or the add form) is open beside the rail. False draws the icon rail alone. Default true. */
  open?: boolean
  /** Window edge the panel is on: the rail hugs it. */
  side?: 'left' | 'right'
  /** Close the open site (back to the rail alone). */
  onClose?(): void
  /** What the panel's sites are playing: shown at the foot of the rail with its controls. */
  nowPlaying?: NowPlaying | null
  /** Unread count per site (from its page title). */
  badges?: Record<ID, number>
  onMedia?(action: 'toggle' | 'next' | 'previous' | 'reveal'): void
}

/** The foot of the rail while something plays in the panel: artwork (click to show it), previous, play / pause, next. */
export function RailNowPlaying({ np, onMedia }: { np: NowPlaying; onMedia(action: 'toggle' | 'next' | 'previous' | 'reveal'): void }) {
  const playing = np.playbackState === 'playing'
  const what = np.artist ? `${np.title || 'Playing'} · ${np.artist}` : np.title || 'Playing'
  return (
    <div className="pn-np" data-testid="rail-now-playing" data-playing={playing ? 'true' : 'false'} role="group" aria-label={`Now playing: ${what}`}>
      <button className="pn-np-art" onClick={() => onMedia('reveal')} title={what} aria-label={`Show ${what}`}>
        {np.artworkUrl ? <img src={np.artworkUrl} alt="" /> : <IconMusic />}
      </button>
      <button className="icon-btn" onClick={() => onMedia('previous')} title="Previous" aria-label="Previous track">
        <IconPrev />
      </button>
      <button className="icon-btn pn-np-toggle" onClick={() => onMedia('toggle')} title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button className="icon-btn" onClick={() => onMedia('next')} title="Next" aria-label="Next track">
        <IconNext />
      </button>
    </div>
  )
}

function Favicon({ def }: { def: PanelDef }) {
  const [failed, setFailed] = useState(false)
  if (def.faviconUrl && !failed) {
    return <img className="pn-fav" src={def.faviconUrl} alt="" onError={() => setFailed(true)} />
  }
  return def.kind === 'music' ? <IconMusic /> : def.kind === 'readLater' ? <IconReadLater /> : def.kind === 'history' ? <IconHistory /> : def.kind === 'notes' ? <IconNotes /> : <IconSite />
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

  const open = p.open ?? true
  const active = p.panels.find((d) => d.id === p.activeId)
  // Lumen's own tools first (Notes, Read Later, Claude), then your sites, as two groups.
  const isTool = (d: PanelDef) => d.kind === 'notes' || d.kind === 'readLater' || d.kind === 'history' || !!d.builtin
  const tools = p.panels.filter(isTool)
  const sites = p.panels.filter((d) => !isTool(d))
  const playingId = p.nowPlaying?.source.kind === 'panel' && p.nowPlaying.playbackState === 'playing' ? p.nowPlaying.source.id : null
  const icon = (d: PanelDef) => {
    const shown = open && !p.form && d.id === p.activeId
    return (
      <button
        key={d.id}
        className={`pn-tab${shown ? ' active' : ''}${d.id === playingId ? ' playing' : ''}`}
        title={[d.title, p.badges?.[d.id] ? `${badgeText(p.badges[d.id]!)} unread` : '', d.id === playingId ? 'playing' : ''].filter(Boolean).join(' · ')}
        aria-label={d.title}
        aria-pressed={shown}
        data-panel-id={d.id}
        onClick={() => p.onSelect(d.id)}
        onContextMenu={(e) => {
          e.preventDefault()
          p.onContextMenu(d.id)
        }}
      >
        <Favicon def={d} />
        {!!p.badges?.[d.id] && (
          <span className="pn-badge" data-testid="rail-badge" aria-hidden>
            {badgeText(p.badges[d.id]!)}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className={`pn-frame${open ? ' open' : ' rail-only'}`} data-side={p.side ?? 'right'} data-open={open ? 'true' : 'false'}>
      {open && (
        <div className="pn-main">
          <div className="pn-resize no-drag" onPointerDown={down} role="separator" aria-orientation="vertical" aria-label="Resize panel" />
          <div className="pn-strip" style={{ height: PANEL_STRIP_HEIGHT }}>
            <span className="pn-head-title" data-testid="panel-title">
              {p.form?.kind === 'add' ? 'Add a site' : (active?.title ?? '')}
            </span>
            <span className="pn-spacer" />
            {!p.form && p.actions}
            {!p.form && p.size && p.onSetSize && <ExpandButton size={p.size} onSetSize={p.onSetSize} />}
            {p.onClose && (
              <button className="icon-btn" title="Close" aria-label="Close panel" data-testid="panel-close" onClick={p.onClose}>
                <IconClose />
              </button>
            )}
          </div>
          {p.form?.kind === 'add' && <UrlForm onSubmit={p.onAdd} onCancel={p.onCloseForm} canAddMusic={p.canAddMusic} onAddMusic={p.onAddMusic} />}
          {renaming && <RenameForm def={renaming} onSubmit={(t) => p.onRename(renaming.id, t)} onCancel={p.onCloseForm} />}
          {!p.form && p.body}
        </div>
      )}
      <nav className="pn-rail" aria-label="Panel sites" data-testid="panel-rail">
        {tools.map(icon)}
        {tools.length > 0 && sites.length > 0 && <span className="pn-rail-sep" aria-hidden />}
        {sites.map(icon)}
        <button className="pn-tab pn-rail-add" title="Add a site" aria-label="Add a site" onClick={p.onOpenAdd}>
          <IconAdd />
        </button>
        <span className="pn-spacer" />
        {p.nowPlaying && p.onMedia && <RailNowPlaying np={p.nowPlaying} onMedia={p.onMedia} />}
      </nav>
    </div>
  )
}
