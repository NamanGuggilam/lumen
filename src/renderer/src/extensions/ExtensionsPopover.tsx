import { useCallback, useEffect, useState } from 'react'
import { MAX_PINNED_EXTENSIONS, type ExtensionInfo } from '../../../shared/extensions'
import type { Rect } from '../../../shared/ipc'
import { normalSpaces } from '../chrome/sidebar/model'
import { IconPin } from '../icons'
import { useUi } from '../stores/ui'
import { ExtBadge, ExtensionIcon } from './parts'
import { useExtensions } from './store'
import './extensions.css'

export const PIN_LIMIT_MESSAGE = `You can pin up to ${MAX_PINNED_EXTENSIONS} extensions per Space. Unpin one to pin another.`

export interface ScopeSpace {
  id: string
  name: string
}

type ScopeResult = { ok: boolean; error?: string }

/** "On in all Spaces" / "On in specific Spaces" (with a Space picker). A refused change shows main's text and stays on All. */
export function ScopeControl({
  ext,
  spaces,
  activeSpaceId,
  onSetSpaces,
}: {
  ext: ExtensionInfo
  spaces: ScopeSpace[]
  activeSpaceId: string
  onSetSpaces: (ext: ExtensionInfo, spaces: 'all' | string[]) => Promise<ScopeResult>
}) {
  const current = ext.spaces ?? 'all'
  const [mode, setMode] = useState<'all' | 'some'>(current === 'all' ? 'all' : 'some')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setMode(current === 'all' ? 'all' : 'some'), [current])
  const chosen = current === 'all' ? [activeSpaceId] : current
  // A refusal keeps the choice at All Spaces, even if the extension's record echoes the attempt.
  const shown = error ? 'all' : mode

  const apply = async (next: 'all' | string[]) => {
    setError(null)
    let r: ScopeResult
    try {
      r = await onSetSpaces(ext, next)
    } catch {
      r = { ok: false, error: 'Could not change where this extension runs.' }
    }
    if (!r.ok) {
      setError(r.error || 'Could not change where this extension runs.')
      setMode('all')
    }
  }
  const name = `scope-${ext.id}`
  return (
    <div className="extmenu-scope" role="radiogroup" aria-label={`Where ${ext.name} is on`} data-testid="ext-scope">
      <label className="extmenu-radio">
        <input
          type="radio"
          name={name}
          checked={shown === 'all'}
          data-testid="ext-scope-all"
          onChange={() => {
            setMode('all')
            void apply('all')
          }}
        />
        <span>On in all Spaces</span>
      </label>
      <label className="extmenu-radio">
        <input
          type="radio"
          name={name}
          checked={shown === 'some'}
          data-testid="ext-scope-some"
          onChange={() => {
            setMode('some')
            void apply(chosen)
          }}
        />
        <span>On in specific Spaces</span>
      </label>
      {shown === 'some' && (
        <div className="extmenu-spaces">
          {spaces.map((sp) => (
            <label key={sp.id} className="extmenu-radio">
              <input
                type="checkbox"
                checked={chosen.includes(sp.id)}
                data-testid="ext-scope-space"
                data-space-id={sp.id}
                onChange={(e) => void apply(e.target.checked ? [...chosen, sp.id] : chosen.filter((x) => x !== sp.id))}
              />
              <span>{sp.name}</span>
            </label>
          ))}
        </div>
      )}
      {ext.spacesNote && !error && <p className="extmenu-note-inline">{ext.spacesNote}</p>}
      {error && (
        <p className="extmenu-error" role="alert" data-testid="ext-scope-error">
          {error}
        </p>
      )}
    </div>
  )
}

/** Presentational popover: the active profile's extensions, each with "Pin to this Space" and where it is on. */
export function ExtensionsCard({
  list,
  note,
  spaces,
  activeSpaceId,
  onActivate,
  onPinToSpace,
  onSetSpaces,
  onManage,
}: {
  list: ExtensionInfo[]
  note?: string | null
  spaces: ScopeSpace[]
  activeSpaceId: string
  onActivate: (ext: ExtensionInfo, anchor: Rect) => void
  onPinToSpace: (ext: ExtensionInfo) => void
  onSetSpaces: (ext: ExtensionInfo, spaces: 'all' | string[]) => Promise<ScopeResult>
  onManage: () => void
}) {
  return (
    <div className="extmenu" role="dialog" aria-label="Extensions" data-testid="ext-menu">
      {list.length === 0 ? (
        <p className="extmenu-empty">No extensions yet. Add one from the Chrome Web Store in Settings.</p>
      ) : (
        <ul className="extmenu-list">
          {list.map((ext) => {
            const off = !ext.enabled || !!ext.blockedReason
            const pinned = !!ext.pinnedSpaceIds?.includes(activeSpaceId)
            return (
              <li key={ext.id} className={`extmenu-row${off ? ' is-off' : ''}`} data-testid="ext-row" data-ext-id={ext.id}>
                <button
                  type="button"
                  className="extmenu-main"
                  disabled={off}
                  title={ext.blockedReason ?? ext.action?.title ?? ext.name}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    onActivate(ext, { x: r.x, y: r.y, width: r.width, height: r.height })
                  }}
                >
                  <ExtensionIcon name={ext.name} icon={ext.icon} />
                  <span className="extmenu-name">{ext.name}</span>
                  <ExtBadge ext={ext} />
                  {off && <span className="extmenu-state">{ext.blockedReason ? 'Not supported' : 'Off'}</span>}
                </button>
                <button
                  type="button"
                  className={`icon-btn extmenu-pin${pinned ? ' is-on' : ''}`}
                  aria-pressed={pinned}
                  aria-label={pinned ? `Unpin ${ext.name} from this Space` : `Pin ${ext.name} to this Space`}
                  title={pinned ? 'Unpin from this Space' : 'Pin to this Space'}
                  data-testid="ext-pin"
                  disabled={off}
                  onClick={() => onPinToSpace(ext)}
                >
                  <IconPin />
                </button>
                {!off && <ScopeControl ext={ext} spaces={spaces} activeSpaceId={activeSpaceId} onSetSpaces={onSetSpaces} />}
              </li>
            )
          })}
        </ul>
      )}
      {note && (
        <p className="extmenu-note" role="status" data-testid="ext-note">
          {note}
        </p>
      )}
      <button type="button" className="sb-link extmenu-manage" onClick={onManage} data-testid="ext-manage">
        Manage extensions
      </button>
    </div>
  )
}

/** Overlay container for kind 'extensions': anchored under the header icon, Esc / click-away closes. */
export function ExtensionsPopover({ anchor, onClose }: { anchor: Rect | null; onClose: () => void }) {
  const list = useExtensions((s) => s.list)
  const state = useUi((st) => st.state)
  const [note, setNote] = useState<string | null>(null)
  const api = window.browserAPI
  const activeSpaceId = state?.activeSpaceId ?? ''
  const spaces = normalSpaces(state?.spaces ?? []).map((sp) => ({ id: sp.id, name: sp.name }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const pinToSpace = useCallback(
    (ext: ExtensionInfo) => {
      setNote(null)
      const pinned = !!ext.pinnedSpaceIds?.includes(activeSpaceId)
      if (!pinned && list.filter((e) => e.pinnedSpaceIds?.includes(activeSpaceId)).length >= MAX_PINNED_EXTENSIONS) return setNote(PIN_LIMIT_MESSAGE)
      void Promise.resolve(api.invoke('extensions:pinToSpace', { id: ext.id, spaceId: activeSpaceId, pinned: !pinned })).catch((e: Error) =>
        setNote(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^IPC [^:]+: /, '')),
      )
    },
    [api, list, activeSpaceId],
  )
  const setSpaces = useCallback(
    (ext: ExtensionInfo, next: 'all' | string[]) => api.invoke('extensions:setSpaces', { id: ext.id, profileId: ext.profileId, spaces: next }),
    [api],
  )

  const width = 256
  const a = anchor ?? { x: 0, y: 0, width: 0, height: 0 }
  const margin = 8
  const left = Math.max(margin, Math.min(a.x, window.innerWidth - width - margin))
  return (
    <div
      className="extmenu-pos"
      // Under the button, or above it when the button sits in the lower half (the sidebar footer).
      style={a.y > window.innerHeight / 2 ? { left, bottom: window.innerHeight - a.y + margin } : { left, top: a.y + a.height + margin }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <ExtensionsCard
        list={list}
        note={note}
        spaces={spaces}
        activeSpaceId={activeSpaceId}
        onActivate={(ext, rect) => {
          void api.invoke('extensions:activate', { id: ext.id, anchor: rect })
        }}
        onPinToSpace={pinToSpace}
        onSetSpaces={setSpaces}
        onManage={() => {
          void api.invoke('settings:openSection', { section: 'extensions' })
          onClose()
        }}
      />
    </div>
  )
}
