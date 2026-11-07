import { useEffect, useRef, useState } from 'react'
import { KIND_LABEL, KIND_VERB, type PermissionPromptPayload } from '../../../shared/permissions'

/** One permission prompt: origin, what it wants, Allow / Block, Remember. Esc = Block (this time). */
export function PermissionPrompt({
  prompt,
  onAnswer,
}: {
  prompt: PermissionPromptPayload
  onAnswer: (a: { decision: 'allow' | 'deny'; remember: boolean; sourceId?: string }) => void
}) {
  const [remember, setRemember] = useState(false)
  const [source, setSource] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const picker = prompt.sources !== undefined

  useEffect(() => {
    setRemember(false)
    setSource(null)
    root.current?.focus()
  }, [prompt.requestId])

  const what = prompt.kinds.map((k) => KIND_VERB[k]).join(' and ')
  return (
    <div className="perm-layer">
      <div
        ref={root}
        className="perm"
        role="alertdialog"
        aria-label={`${prompt.origin} permission request`}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onAnswer({ decision: 'deny', remember: false })
          }
        }}
      >
        <div className="perm-title">
          <span className="perm-origin">{prompt.origin}</span> wants to {what}
        </div>
        <div className="perm-kinds caps">{prompt.kinds.map((k) => KIND_LABEL[k]).join(' · ')}</div>
        {picker && (
          <div className="perm-sources" role="listbox" aria-label="Choose what to share">
            {prompt.sources!.map((s) => (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={source === s.id}
                className={`perm-source ${source === s.id ? 'selected' : ''}`}
                onClick={() => setSource(s.id)}
              >
                <img src={s.thumbnail} alt="" draggable={false} />
                <span className="perm-source-name">{s.name}</span>
              </button>
            ))}
          </div>
        )}
        {prompt.canRemember && (
          <label className="perm-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Remember for this site</span>
          </label>
        )}
        <div className="perm-actions">
          {prompt.waiting > 0 && <span className="perm-waiting">{prompt.waiting} more waiting</span>}
          <span className="st-grow" />
          <button type="button" className="btn btn-secondary" onClick={() => onAnswer({ decision: 'deny', remember })}>
            Block
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={picker && !source}
            onClick={() => onAnswer({ decision: 'allow', remember, sourceId: source ?? undefined })}
          >
            {picker ? 'Share' : 'Allow'}
          </button>
        </div>
      </div>
    </div>
  )
}
