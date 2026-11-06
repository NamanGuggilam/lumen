import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { SPACE_PALETTE, type Space } from '../../../../shared/model'
import { IconBack, IconForward, IconPlus } from '../../icons'
import { useSidebar } from './context'
import { isHexColor, moveId } from './model'

const EMOJI_CHOICES = ['⚛️', '🧩', '🎓', '🏠', '💼', '🎮', '📚', '🧪']

type EditorMode = { kind: 'edit'; id: string } | { kind: 'create' }

export function SpaceBar() {
  const { snapshot, actions, drag } = useSidebar()
  const { spaces, activeSpaceId } = snapshot
  const [editor, setEditor] = useState<EditorMode | null>(null)
  const active = spaces.find((s) => s.id === activeSpaceId)
  const over = drag?.target?.zone === 'space' ? drag.target.spaceId : null

  return (
    <div className="sb-spacebar no-drag">
      <div className="sb-dots" role="tablist" aria-label="Spaces">
        {spaces.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === activeSpaceId}
            title={s.name}
            data-dnd-space={s.id}
            className={`sb-dot${s.id === activeSpaceId ? ' active' : ''}${s.icon ? ' has-emoji' : ''}${over === s.id ? ' drop-over' : ''}`}
            style={{ '--dot': s.color } as CSSProperties}
            onClick={() => actions.activateSpace(s.id)}
            onDoubleClick={() => setEditor({ kind: 'edit', id: s.id })}
            onContextMenu={(e) => {
              e.preventDefault()
              setEditor({ kind: 'edit', id: s.id })
            }}
          >
            {s.icon ? <span className="sb-dot-emoji">{s.icon}</span> : <span className="sb-dot-core" />}
          </button>
        ))}
        <button className="icon-btn sb-dot-add" title="New Space" aria-label="New Space" onClick={() => setEditor({ kind: 'create' })}>
          <IconPlus />
        </button>
      </div>
      {snapshot.settings.sidebar.showSpaceNames && active && <span className="sb-space-name">{active.name}</span>}
      {editor && (
        <SpaceEditor
          key={editor.kind === 'edit' ? editor.id : 'create'}
          space={editor.kind === 'edit' ? spaces.find((s) => s.id === editor.id) : undefined}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  )
}

function SpaceEditor({ space, onClose }: { space?: Space; onClose: () => void }) {
  const { snapshot, actions } = useSidebar()
  const ref = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(space?.name ?? '')
  const [color, setColor] = useState(space?.color ?? SPACE_PALETTE[0]!)
  const [hex, setHex] = useState(space?.color ?? SPACE_PALETTE[0]!)
  const [icon, setIcon] = useState(space?.icon ?? '')
  const [confirming, setConfirming] = useState(false)
  const ids = snapshot.spaces.map((s) => s.id)

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])

  const pick = (c: string) => {
    setColor(c)
    setHex(c)
  }
  const save = () => {
    const finalName = name.trim() || space?.name || 'Space'
    if (space) void actions.updateSpace(space.id, { name: finalName, color, icon })
    else void actions.createSpace({ name: finalName, color, icon: icon || undefined })
    onClose()
  }

  return (
    <div ref={ref} className="sb-pop" role="dialog" aria-label={space ? 'Edit Space' : 'New Space'}>
      <input
        className="sb-input sb-pop-name"
        autoFocus
        placeholder="Space name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') onClose()
        }}
      />
      <div className="sb-swatches" role="radiogroup" aria-label="Colour">
        {SPACE_PALETTE.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={c.toLowerCase() === color.toLowerCase()}
            aria-label={c}
            className="sb-swatch"
            style={{ '--swatch': c } as CSSProperties}
            onClick={() => pick(c)}
          />
        ))}
      </div>
      <div className="sb-pop-row">
        <span className="sb-swatch sb-swatch-preview" style={{ '--swatch': color } as CSSProperties} />
        <input
          className="sb-input"
          aria-label="Custom hex colour"
          value={hex}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            setHex(e.target.value)
            if (isHexColor(e.target.value)) setColor(e.target.value.toLowerCase())
          }}
        />
        <input
          className="sb-input sb-emoji-input"
          aria-label="Emoji"
          placeholder="🙂"
          value={icon}
          onChange={(e) => setIcon([...e.target.value].slice(-2).join('').slice(-4))}
        />
      </div>
      <div className="sb-emoji-row">
        {EMOJI_CHOICES.map((em) => (
          <button key={em} className="icon-btn" aria-label={`Use ${em}`} onClick={() => setIcon(em)}>
            {em}
          </button>
        ))}
        <button className="sb-link" onClick={() => setIcon('')}>
          None
        </button>
      </div>
      <div className="sb-pop-row sb-pop-foot">
        {space && (
          <>
            <button
              className="icon-btn"
              title="Move left"
              disabled={ids.indexOf(space.id) <= 0}
              onClick={() => actions.reorderSpaces(moveId(ids, space.id, -1))}
            >
              <IconBack />
            </button>
            <button
              className="icon-btn"
              title="Move right"
              disabled={ids.indexOf(space.id) >= ids.length - 1}
              onClick={() => actions.reorderSpaces(moveId(ids, space.id, 1))}
            >
              <IconForward />
            </button>
            {confirming ? (
              <button
                className="sb-link danger"
                onClick={() => {
                  void actions.deleteSpace(space.id)
                  onClose()
                }}
              >
                Confirm delete
              </button>
            ) : (
              <button className="sb-link danger" disabled={ids.length <= 1} onClick={() => setConfirming(true)}>
                Delete
              </button>
            )}
          </>
        )}
        <span className="sb-spacer" />
        <button className="sb-primary" onClick={save}>
          {space ? 'Save' : 'Create'}
        </button>
      </div>
    </div>
  )
}
