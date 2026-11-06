import { useState, type CSSProperties } from 'react'
import { IconPlus } from '../../icons'
import { useSidebar } from './context'
import { inboxSpace, normalSpaces } from './model'
import { SpaceEditor } from './SpaceEditor'

type EditorMode = { kind: 'edit'; id: string } | { kind: 'create' }

/** Emoji chips for the normal Spaces, the active Space's name, and "+". */
export function SpaceRow() {
  const { snapshot, actions, drag } = useSidebar()
  const { spaces, activeSpaceId } = snapshot
  const [editor, setEditor] = useState<EditorMode | null>(null)
  const chips = normalSpaces(spaces)
  const active = spaces.find((s) => s.id === activeSpaceId)
  const inbox = inboxSpace(spaces)
  const over = drag?.target?.zone === 'space' ? drag.target.spaceId : null
  const editable = active && active.kind !== 'inbox' ? active : undefined

  return (
    <div className="sb-spacebar no-drag">
      <div className="sb-dots" role="tablist" aria-label="Spaces">
        {chips.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === activeSpaceId}
            title={s.private ? s.name + ' (private)' : s.name}
            data-dnd-space={s.id}
            className={
              'sb-dot' +
              (s.id === activeSpaceId ? ' active' : '') +
              (s.icon ? ' has-emoji' : '') +
              (over === s.id ? ' drop-over' : '')
            }
            style={{ '--dot': s.color } as CSSProperties}
            onClick={() => actions.activateSpace(s.id)}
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
      {snapshot.settings.sidebar.showSpaceNames && active && (
        <button
          className="sb-space-name"
          title={editable ? 'Edit ' + active.name : active.name}
          disabled={!editable}
          onClick={() => editable && setEditor({ kind: 'edit', id: editable.id })}
        >
          {active.kind === 'inbox' ? 'Inbox' : active.name}
        </button>
      )}
      {editor && (
        <SpaceEditor
          key={editor.kind === 'edit' ? editor.id : 'create'}
          space={editor.kind === 'edit' ? spaces.find((s) => s.id === editor.id && s.id !== inbox?.id) : undefined}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  )
}
